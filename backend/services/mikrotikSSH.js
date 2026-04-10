// services/mikrotikSSH.js - Conexão SSH com MikroTik via RouterOS API
const { Client } = require('ssh2');

const SSH_TIMEOUT      = parseInt(process.env.SSH_TIMEOUT)       || 15000;
const SSH_SCRIPT_TIMEOUT = parseInt(process.env.SSH_SCRIPT_TIMEOUT) || 60000;

/**
 * Executa múltiplos comandos no MikroTik via SSH
 */
function execCommands(config, commands, timeoutMs) {
  const limit = timeoutMs || SSH_TIMEOUT;
  return new Promise((resolve, reject) => {
    const conn = new Client();
    const results = [];
    let cmdIndex = 0;
    let finished = false;
    let connectionReady = false;

    const finish = (err, value) => {
      if (finished) return;
      finished = true;
      clearTimeout(timeout);
      try { conn.end(); } catch (_) {}
      if (err) reject(err);
      else resolve(value);
    };

    const timeout = setTimeout(() => {
      try { conn.destroy(); } catch (_) {}
      finish(new Error('SSH connection timeout'));
    }, limit);

    conn.on('ready', () => {
      connectionReady = true;
      if (conn._sock && typeof conn._sock.on === 'function') {
        conn._sock.on('error', () => {});
      }
      const runNext = () => {
        if (finished) return;
        if (cmdIndex >= commands.length) {
          return finish(null, results);
        }
        const cmd = commands[cmdIndex++];
        if (!conn._sock || conn._sock.destroyed) {
          return finish(new Error('SSH connection closed before command execution'));
        }
        try {
          conn.exec(cmd, (err, stream) => {
            if (err) return finish(err);
            let stdout = '', stderr = '';
            stream.on('data', d => stdout += d.toString());
            stream.stderr.on('data', d => stderr += d.toString());
            stream.on('close', () => {
              if (finished) return;
              results.push({ cmd, stdout: stdout.trim(), stderr: stderr.trim() });
              runNext();
            });
            stream.on('error', finish);
          });
        } catch (err) {
          finish(err);
        }
      };
      runNext();
    });

    conn.on('error', err => finish(err));
    conn.on('close', () => {
      if (!finished && connectionReady && cmdIndex < commands.length) {
        finish(new Error('SSH connection closed unexpectedly'));
      }
    });

    // Prefere vpn_ip (IP do túnel VPN) sobre ip local
    const host = config.vpn_ip || config.ip;
    conn.connect({
      host,
      port: config.ssh_port || 22,
      username: config.ssh_user || 'admin',
      password: config.ssh_pass || '',
      readyTimeout: limit,
      algorithms: {
        kex: [
          'curve25519-sha256',
          'curve25519-sha256@libssh.org',
          'ecdh-sha2-nistp256',
          'ecdh-sha2-nistp384',
          'ecdh-sha2-nistp521',
          'diffie-hellman-group14-sha256',
          'diffie-hellman-group14-sha1',
          'diffie-hellman-group1-sha1',
          'diffie-hellman-group-exchange-sha256',
          'diffie-hellman-group-exchange-sha1',
        ],
        serverHostKey: [
          'ssh-ed25519',
          'ecdsa-sha2-nistp256',
          'ecdsa-sha2-nistp384',
          'ecdsa-sha2-nistp521',
          'rsa-sha2-512',
          'rsa-sha2-256',
          'ssh-rsa',
          'ssh-dss',
        ],
        cipher: [
          'chacha20-poly1305@openssh.com',
          'aes128-gcm',
          'aes256-gcm',
          'aes128-ctr',
          'aes192-ctr',
          'aes256-ctr',
          'aes128-cbc',
          '3des-cbc',
        ],
        hmac: [
          'hmac-sha2-512',
          'hmac-sha2-256',
          'hmac-sha1',
          'hmac-md5',
        ],
      },
    });
  });
}

/**
 * Coleta métricas do MikroTik
 */
async function collectMetrics(device) {
  const commands = [
    ':put [/system resource get cpu-load]',
    ':put [/system resource get free-memory]',
    ':put [/system resource get total-memory]',
    ':put [/system resource get uptime]',
    ':put [/system resource get version]',
    ':put [/system resource get board-name]',
    // Tráfego da interface principal
    ':foreach i in=[/interface find running=yes] do={ :put ([/interface get $i name].",".[/interface get $i rx-byte].",".[/interface get $i tx-byte]) }',
    // Temperatura (se disponível)
    ':do { :put [/system health get temperature] } on-error={ :put "N/A" }',
  ];

  const results = await execCommands(device, commands);

  const cpu = parseFloat(results[0]?.stdout) || 0;
  const freeMem = parseInt(results[1]?.stdout) || 0;
  const totalMem = parseInt(results[2]?.stdout) || 1;
  const ramUsed = totalMem - freeMem;
  const ramPct = Math.round((ramUsed / totalMem) * 100);
  const uptime = results[3]?.stdout || '';
  const version = results[4]?.stdout || '';
  const boardName = results[5]?.stdout || '';

  // Parse interface traffic
  let rxBytes = 0, txBytes = 0;
  const ifaceLines = (results[6]?.stdout || '').split('\n').filter(Boolean);
  for (const line of ifaceLines) {
    const parts = line.split(',');
    if (parts.length >= 3 && !parts[0].includes('vpn') && !parts[0].includes('ovpn')) {
      rxBytes += parseInt(parts[1]) || 0;
      txBytes += parseInt(parts[2]) || 0;
    }
  }

  const tempRaw = results[7]?.stdout || 'N/A';
  const temperature = tempRaw !== 'N/A' ? parseFloat(tempRaw) : null;

  return {
    cpu,
    ram_used: ramUsed,
    ram_total: totalMem,
    ram_pct: ramPct,
    uptime,
    rx_bytes: rxBytes,
    tx_bytes: txBytes,
    temperature,
    version,
    board_name: boardName,
  };
}

/**
 * Testa conectividade SSH simples
 */
async function testConnection(device) {
  try {
    const results = await execCommands(device, [':put [/system resource get uptime]']);
    return { success: true, uptime: results[0]?.stdout };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

async function pingFromRouter(device, targetIp) {
  if (!targetIp) return { online: false, latencyMs: null };

  const results = await execCommands(device, [
    `:local c [/ping address="${targetIp}" count=1 interval=300ms]; :put ("count=" . $c)`,
    `/ping ${targetIp} count=1 interval=300ms`,
  ], 8000);

  const countOut = results[0]?.stdout || '';
  const pingOut = results[1]?.stdout || '';
  const countMatch = countOut.match(/count=(\d+)/i);
  const timeMatch = pingOut.match(/time=([0-9]+)ms/i);
  const online = Number(countMatch?.[1] || 0) > 0 || /sent=1 received=1/i.test(pingOut);

  return {
    online,
    latencyMs: timeMatch ? Number(timeMatch[1]) : null,
  };
}

async function pingManyFromRouter(device, targetIps = []) {
  const uniqueTargets = [...new Set((targetIps || []).filter(Boolean))];
  if (uniqueTargets.length === 0) return new Map();

  const commands = uniqueTargets.map((targetIp) =>
    `/ping address="${targetIp}" count=1 interval=300ms`
  );

  const results = await execCommands(device, commands, Math.max(8000, uniqueTargets.length * 1500));
  const statusMap = new Map();

  for (let i = 0; i < uniqueTargets.length; i += 1) {
    const targetIp = uniqueTargets[i];
    const stdout = results[i]?.stdout || '';
    const receivedMatch = stdout.match(/received=(\d+)/i);
    const timeMatch = stdout.match(/time=([0-9]+)ms/i);
    statusMap.set(targetIp, {
      online: Number(receivedMatch?.[1] || 0) > 0 || /time=\d+ms/i.test(stdout),
      latencyMs: timeMatch ? Number(timeMatch[1]) : null,
    });
  }

  return statusMap;
}

async function ensureWebAccess(device) {
  const inspect = await execCommands(device, [
    ':do { :put [/ip service get [find name="www"] address] } on-error={ :put "__ERR__" }',
    ':do { :put [/ip service get [find name="www"] disabled] } on-error={ :put "__ERR__" }',
    ':do { :put [/ip service get [find name="www-ssl"] disabled] } on-error={ :put "__ERR__" }',
  ], 12000);

  const wwwAddress = String(inspect[0]?.stdout || '').trim();
  const wwwDisabled = String(inspect[1]?.stdout || '').trim() === 'true';
  const wwwSslDisabled = String(inspect[2]?.stdout || '').trim() === 'true';

  const needsFix =
    wwwAddress === '__ERR__' ||
    wwwDisabled ||
    wwwAddress !== '' ||
    !wwwSslDisabled;

  if (!needsFix) {
    return { changed: false };
  }

  await execCommands(device, [
    '/ip service set www port=80 address="" disabled=no',
    '/ip service set www-ssl port=443 address="" disabled=yes',
    '/ip service disable www',
    ':delay 2s',
    '/ip service enable www',
  ], 20000);

  return {
    changed: true,
    previous: {
      wwwAddress,
      wwwDisabled,
      wwwSslDisabled,
    },
  };
}

/**
 * Obtém informações básicas do dispositivo
 */
async function getDeviceInfo(device) {
  const commands = [
    ':put [/system resource get board-name]',
    ':put [/system resource get version]',
    ':put [/system identity get name]',
    ':put [/system resource get architecture-name]',
    // Lista de interfaces
    ':foreach i in=[/interface find] do={ :put ([/interface get $i name]."|".[/interface get $i type]."|".[/interface get $i running]) }',
    // IPs
    ':foreach a in=[/ip address find] do={ :put ([/ip address get $a address]."|".[/ip address get $a interface]) }',
    // Rota default
    ':put [/ip route get [find dst-address="0.0.0.0/0" distance=1] gateway]',
  ];

  const results = await execCommands(device, commands);
  
  return {
    board: results[0]?.stdout || 'Unknown',
    version: results[1]?.stdout || 'Unknown',
    identity: results[2]?.stdout || 'Unknown',
    arch: results[3]?.stdout || 'Unknown',
    interfaces: (results[4]?.stdout || '').split('\n').filter(Boolean).map(l => {
      const [name, type, running] = l.split('|');
      return { name, type, running: running === 'true' };
    }),
    addresses: (results[5]?.stdout || '').split('\n').filter(Boolean).map(l => {
      const [address, iface] = l.split('|');
      return { address, interface: iface };
    }),
    defaultGateway: results[6]?.stdout || '',
  };
}

/**
 * Executa um script RouterOS via /system script (add → run → remove).
 * Atenção: só use para scripts SEM blocos (sem :foreach, sem :if com chaves),
 * pois o SSH exec não suporta newlines no source= de forma confiável.
 * Para operações bulk com loop, use execCommands() com array de comandos.
 */
async function execScript(device, scriptLines) {
  const name = `mkt-tmp-${Date.now()}`;
  // Usa \n como separador e escapa somente o necessário pro RouterOS
  const source = scriptLines
    .join('\n')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"');
  await execCommands(device, [
    `/system script add name="${name}" source="${source}"`,
    `/system script run ${name}`,
    `/system script remove [find name="${name}"]`,
  ], SSH_SCRIPT_TIMEOUT);
  return { success: true };
}

async function reconnectOvpnClient(device, interfaceName = 'ovpn-manager') {
  const safeName = String(interfaceName || 'ovpn-manager').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  const schedulerName = `mkt-reconnect-${Date.now()}`;
  const source = [
    `/interface ovpn-client disable [find name="${safeName}"]`,
    ':delay 5s',
    `/interface ovpn-client enable [find name="${safeName}"]`,
    `/system scheduler remove [find name="${schedulerName}"]`,
  ]
    .join('\r\n')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"');

  // Agenda a reconexao localmente para que o SSH atual possa retornar antes de o tunel cair.
  await execCommands(device, [
    `/system scheduler remove [find name="${schedulerName}"]`,
    `/system scheduler add name="${schedulerName}" start-time=startup interval=0s on-event="${source}"`,
    `/system scheduler run [find name="${schedulerName}"]`,
  ], 12000);

  return { success: true, scheduled: true };
}

module.exports = {
  execCommands,
  execScript,
  collectMetrics,
  testConnection,
  getDeviceInfo,
  pingFromRouter,
  pingManyFromRouter,
  reconnectOvpnClient,
  ensureWebAccess,
};
