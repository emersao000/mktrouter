const net = require('net');
const { Client } = require('ssh2');

const SSH_TIMEOUT = parseInt(process.env.SSH_TIMEOUT || '15000', 10);
const tunnelCache = new Map();
const connectionCache = new Map();

function connectionKey(device) {
  return String(device?.id || `${device?.vpn_ip || device?.ip}:${device?.ssh_port || 22}`);
}

function buildConnectionConfig(device) {
  return {
    host: device.vpn_ip || device.ip,
    port: device.ssh_port || 22,
    username: device.ssh_user || 'admin',
    password: device.ssh_pass || '',
    readyTimeout: SSH_TIMEOUT,
    keepaliveInterval: 10000,
    keepaliveCountMax: 3,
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
  };
}

function createSshConnection(device) {
  return new Promise((resolve, reject) => {
    const conn = new Client();
    let finished = false;
    const fail = (err) => {
      clearTimeout(timeout);
      if (finished) return;
      finished = true;
      reject(err);
    };
    const timeout = setTimeout(() => {
      try { conn.destroy(); } catch (_) {}
      fail(new Error('SSH connection timeout'));
    }, SSH_TIMEOUT);

    conn.on('ready', () => {
      clearTimeout(timeout);
      if (finished) return;
      finished = true;
      if (conn._sock && typeof conn._sock.on === 'function') {
        conn._sock.on('error', () => {});
      }
      resolve(conn);
    });

    conn.on('error', fail);
    conn.on('close', () => {
      if (!finished) fail(new Error('SSH connection closed before ready'));
    });

    conn.connect(buildConnectionConfig(device));
  });
}

async function getRouterConnection(device) {
  const key = connectionKey(device);
  const cached = connectionCache.get(key);
  if (cached) return cached;

  const pending = createSshConnection(device).then((conn) => {
    const invalidate = () => {
      if (connectionCache.get(key) === pending) {
        connectionCache.delete(key);
      }
    };
    conn.on('close', invalidate);
    conn.on('end', invalidate);
    conn.on('error', invalidate);
    return conn;
  }).catch((err) => {
    connectionCache.delete(key);
    throw err;
  });

  connectionCache.set(key, pending);
  return pending;
}

async function ensureTunnel(device, targetHost, targetPort) {
  const key = `${connectionKey(device)}|${targetHost}|${targetPort}`;
  const cached = tunnelCache.get(key);
  if (cached) return cached;

  const pending = new Promise((resolve, reject) => {
    const server = net.createServer(async (socket) => {
      socket.on('error', () => {});
      try {
        const conn = await getRouterConnection(device);
        conn.forwardOut('127.0.0.1', 0, targetHost, targetPort, (err, stream) => {
          if (err) {
            socket.destroy(err);
            return;
          }
          stream.on('error', () => {
            try { socket.destroy(); } catch (_) {}
          });
          stream.on('close', () => {
            try { socket.end(); } catch (_) {}
          });
          socket.pipe(stream);
          stream.pipe(socket);
          socket.on('close', () => {
            try { stream.end(); } catch (_) {}
          });
          socket.on('error', () => {
            try { stream.destroy(); } catch (_) {}
          });
        });
      } catch (_) {
        socket.destroy();
      }
    });

    server.on('error', (err) => {
      tunnelCache.delete(key);
      reject(err);
    });

    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        tunnelCache.delete(key);
        reject(new Error('Tunnel listen failed'));
        return;
      }
      resolve({
        host: '127.0.0.1',
        port: address.port,
        close: () => server.close(),
      });
    });
  }).catch((err) => {
    tunnelCache.delete(key);
    throw err;
  });

  tunnelCache.set(key, pending);
  return pending;
}

module.exports = { ensureTunnel };
