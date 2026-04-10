// services/mikrotikActions.js — Firewall completo + WiFi + Bloqueios por categoria
const { execCommands } = require('./mikrotikSSH');
const {
  assertDomain,
  assertIPv4OrCIDR,
  assertListName,
  assertPortList,
  assertProtocol,
  assertSafeText,
  escapeRouterOSString,
  normalizeText,
} = require('../utils/security');

const SSH_SCRIPT_TIMEOUT = parseInt(process.env.SSH_SCRIPT_TIMEOUT || '60000', 10);
const CONTENT_FILTER_TIMEOUT = parseInt(process.env.CONTENT_FILTER_TIMEOUT || '180000', 10);
const DNS_BLOCK_ADDRESS = process.env.DNS_BLOCK_ADDRESS || '127.0.0.1';
const MANAGER_VPN_SUBNET = process.env.MANAGER_VPN_SUBNET || '10.99.0.0/16';
const DEFAULT_NEUTRAL_DNS = process.env.DEFAULT_NEUTRAL_DNS || '1.1.1.1,1.0.0.1';

// ============================================================
// LISTAS DE DOMÍNIOS POR CATEGORIA
// ============================================================
const DOMAIN_LISTS = {
  adult: [
    'pornhub.com','xvideos.com','xnxx.com','xhamster.com','redtube.com',
    'youporn.com','tube8.com','spankbang.com','eporner.com','beeg.com',
    'tnaflix.com','drtuber.com','nuvid.com','porndig.com','4tube.com',
    'fapdu.com','fuq.com','hardsextube.com','keezmovies.com','maturetube.com',
    'onlyfans.com','stripchat.com','chaturbate.com','livejasmin.com','cam4.com',
    'bongacams.com','myfreecams.com','streamate.com','sex.com','porn.com',
    'xxx.com','adult.com','playboy.com','penthouse.com','brazzers.com',
    'bangbros.com','naughtyamerica.com','realitykings.com','xempire.com',
    'digitalplayground.com','mofos.com','babes.com','twistys.com','wicked.com',
    'girlfriendsfilms.com','deviante.com','kink.com','clips4sale.com','manyvids.com',
  ],
  gambling: [
    'bet365.com','pokerstars.com','888casino.com','betfair.com','williamhill.com',
    'unibet.com','betway.com','1xbet.com','sportingbet.com','bwin.com',
    'ladbrokes.com','coral.co.uk','paddy power.com','bovada.lv','draftkings.com',
    'fanduel.com','pointsbet.com','caesarssportsbook.com','barstoolsports.com',
    'superbet.com','betano.com','betsson.com','paf.com','nordicbet.com',
    'betclic.com','sportpesa.com','betpawa.com','mozzartbet.com','blaze.com',
    'estrela.bet','vaidebet.com','betfiery.com','brbet.com','f12.bet',
    'esportes.bet','galera.bet','sportsbetting.ag','mybookie.ag','betonline.ag',
    'pinnacle.com','sbobet.com','fun88.com','188bet.com','dafabet.com',
    'betnacional.com','novibet.com','kto.bet.br','pixbet.com','bet7k.com',
    'parimatch.com','stake.com','betboo.com','betsul.com','betmotion.com',
  ],
  social: [
    'facebook.com','instagram.com','twitter.com','x.com','tiktok.com',
    'snapchat.com','pinterest.com','linkedin.com','tumblr.com','reddit.com',
    'discord.com','telegram.org','whatsapp.com','wechat.com','line.me',
    'vk.com','odnoklassniki.ru','weibo.com','douyin.com','kwai.com',
    'fbcdn.net','cdninstagram.com','instagram.cdn','twimg.com','tweetdeck.com',
    't.co','redditstatic.com','redd.it','discord.gg','discordapp.com',
    'telegram.me','t.me','whatsapp.net','meta.com','messenger.com',
    'threads.net','linktr.ee','beacons.ai',
  ],
  streaming: [
    'netflix.com','youtube.com','twitch.tv','disneyplus.com','hbomax.com',
    'primevideo.com','hulu.com','peacocktv.com','paramountplus.com','appletv.com',
    'crunchyroll.com','funimation.com','globoplay.globo.com','telecine.com.br',
    'looke.com.br','mubi.com','curiositystream.com','discoveryplus.com',
    'youtube-nocookie.com','youtu.be','ytimg.com','googlevideo.com','youtubei.googleapis.com',
    'yt3.ggpht.com','spotify.com','spotifycdn.com','scdn.co','spotifycdn.net',
    'deezer.com','deezer.net','soundcloud.com','sndcdn.com','vimeo.com',
    'dailymotion.com','pluto.tv','plex.tv',
  ],
  games: [
    'steampowered.com','epicgames.com','roblox.com','minecraft.net','ea.com',
    'ubisoft.com','activision.com','blizzard.com','battlenet.com','origin.com',
    'gog.com','itch.io','leagueoflegends.com','dota2.com','fortnite.com',
    'pubg.com','valorant.com','freefire.garena.com','supercell.com','king.com',
    'garena.com','gamevil.com','nexon.com','ncsoft.com','perfectworld.com',
    'riotgames.com','riotcdn.net','playstation.com','xboxlive.com','nintendo.com',
    'rockstargames.com','warframe.com','genshin.hoyoverse.com',
  ],
  torrent: [
    'thepiratebay.org','piratebay.com','1337x.to','rarbg.to','nyaa.si',
    'kickasstorrents.to','limetorrents.info','torrentz2.eu','yts.mx','eztv.re',
    'torrentgalaxy.to','magnetdl.com','bittorrent.com','utorrent.com',
    'rutracker.org','nnm-club.me','toloka.to','tapochek.net','kinozal.tv',
    'torrentdownloads.pro','1337x.tw','extratorrent.st','solidtorrents.to','nyaa.land',
  ],
};

const DNS_FILTER_PROFILES = {
  adult: {
    id: 'adult',
    label: 'Conteudo Adulto',
    provider: 'Cloudflare Family',
    primary: '1.1.1.3',
    secondary: '1.0.0.3',
  },
  family: {
    id: 'family',
    label: 'Adulto + Redes Sociais + Streaming',
    provider: 'CleanBrowsing Family',
    primary: '185.228.168.168',
    secondary: '185.228.169.168',
  },
  safe: {
    id: 'safe',
    label: 'Apostas + Pirataria + tudo',
    provider: 'OpenDNS FamilyShield',
    primary: '208.67.222.123',
    secondary: '208.67.220.123',
  },
  strict: {
    id: 'strict',
    label: 'Tudo acima + Ads',
    provider: 'AdGuard Family',
    primary: '94.140.14.15',
    secondary: '94.140.15.16',
  },
};

const DOH_DOMAINS = [
  'dns.google',
  'google-public-dns-a.google.com',
  'google-public-dns-b.google.com',
  'cloudflare-dns.com',
  'family.cloudflare-dns.com',
  'security.cloudflare-dns.com',
  'mozilla.cloudflare-dns.com',
  'dns.adguard-dns.com',
  'family.adguard-dns.com',
  'dns.quad9.net',
  'dns10.quad9.net',
  'dns11.quad9.net',
  'dns.nextdns.io',
  'dns.cleanbrowsing.org',
  'doh.cleanbrowsing.org',
  'doh.opendns.com',
  'familyshield.opendns.com',
  'dns-family.adguard.com',
  'dns-unfiltered.adguard.com',
];

const REMOVE_CATEGORY_BLOCKS_CMD =
  ':foreach r in=[/ip dns static find] do={ :local c [/ip dns static get $r comment]; :if (([:find $c "mkt-block-adult"] != nil) || ([:find $c "mkt-block-gambling"] != nil) || ([:find $c "mkt-block-social"] != nil) || ([:find $c "mkt-block-streaming"] != nil) || ([:find $c "mkt-block-games"] != nil) || ([:find $c "mkt-block-torrent"] != nil)) do={ /ip dns static remove $r } }';

const REMOVE_ALL_MKT_BLOCKS_CMD =
  ':foreach r in=[/ip dns static find] do={ :local c [/ip dns static get $r comment]; :if ([:find $c "mkt-block-"] != nil) do={ /ip dns static remove $r } }';

function normalizeDnsServers(raw) {
  return String(raw || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function findDnsProfileByServers(servers = []) {
  const normalized = normalizeDnsServers(servers.join(','));
  return Object.values(DNS_FILTER_PROFILES).find((profile) => {
    const target = [profile.primary, profile.secondary];
    return normalized.length === target.length && normalized.every((value, idx) => value === target[idx]);
  }) || null;
}

// ============================================================
// BLOQUEIOS POR CATEGORIA (DNS estático)
// ============================================================

async function getCategoryStatus(device) {
  const cmd = ':foreach r in=[/ip dns static find comment~"mkt-block-"] do={ :put ([/ip dns static get $r comment]."||".[/ip dns static get $r name]) }';
  const results = await execCommands(device, [cmd]);
  const lines = (results[0]?.stdout || '').split('\n').filter(Boolean);
  const active = {};
  for (const line of lines) {
    const [comment] = line.split('||');
    const cat = comment?.replace('mkt-block-', '');
    if (cat) active[cat] = true;
  }
  // Retorna quais categorias estão ativas (basta 1 entrada)
  return {
    adult:     !!active['adult'],
    gambling:  !!active['gambling'],
    social:    !!active['social'],
    streaming: !!active['streaming'],
    games:     !!active['games'],
    torrent:   !!active['torrent'],
  };
}

async function getDnsFilterStatus(device) {
  const results = await execCommands(device, [
    ':do { :put [/ip dns get servers] } on-error={ :put "" }',
    ':do { :put [/ip dns get allow-remote-requests] } on-error={ :put "false" }',
  ], 10000);

  const servers = normalizeDnsServers(results[0]?.stdout || '');
  const allowRemoteRequests = String(results[1]?.stdout || '').trim() === 'true';
  const activeProfile = findDnsProfileByServers(servers);

  return {
    activeProfile: activeProfile?.id || null,
    provider: activeProfile?.provider || null,
    servers,
    allowRemoteRequests,
    profiles: Object.values(DNS_FILTER_PROFILES),
  };
}

async function applyDnsFilterProfile(device, profileId) {
  const profile = profileId ? DNS_FILTER_PROFILES[profileId] : null;
  const commands = [
    REMOVE_CATEGORY_BLOCKS_CMD,
    '/ip dns cache flush',
  ];

  if (profile) {
    commands.unshift(
      `/ip dns set servers="${profile.primary},${profile.secondary}" allow-remote-requests=yes`
    );
  } else {
    commands.unshift(`/ip dns set servers="${DEFAULT_NEUTRAL_DNS}" allow-remote-requests=yes`);
  }

  await execCommands(device, commands, 20000);
  return {
    success: true,
    profile: profile ? {
      id: profile.id,
      label: profile.label,
      provider: profile.provider,
      primary: profile.primary,
      secondary: profile.secondary,
    } : null,
  };
}

async function syncContentEnforcement(device) {
  const probe = await execCommands(device, [
    ':put [:len [/ip dns static find comment~"^mkt-block-(adult|gambling|social|streaming|games|torrent|custom)$"]]',
    ':do { :put [/ip dns get servers] } on-error={ :put "" }',
  ], 10000);

  const activeBlockCount = parseInt(String(probe[0]?.stdout || '0').trim(), 10) || 0;
  const currentServers = normalizeDnsServers(probe[1]?.stdout || '');
  const isManagedDnsProfile = !!findDnsProfileByServers(currentServers);
  const commands = [
    '/ip firewall nat remove [find comment="mkt-dns-enforce-udp"]',
    '/ip firewall nat remove [find comment="mkt-dns-enforce-tcp"]',
    '/ip firewall filter remove [find comment="mkt-block-dot-tcp"]',
    '/ip firewall filter remove [find comment="mkt-block-dot-udp"]',
    ':foreach r in=[/ip dns static find] do={ :local c [/ip dns static get $r comment]; :if ([:find $c "mkt-block-doh"] != nil) do={ /ip dns static remove $r } }',
  ];

  // O modo atual da UI é por categorias/listas.
  // Se sobrou um perfil DNS antigo aplicado pela versão anterior, limpamos
  // automaticamente para não manter bloqueio "fantasma" no MikroTik.
  if (isManagedDnsProfile) {
    commands.unshift(`/ip dns set servers="${DEFAULT_NEUTRAL_DNS}" allow-remote-requests=yes`);
  }

  if (activeBlockCount > 0) {
    if (!isManagedDnsProfile) {
      commands.push('/ip dns set allow-remote-requests=yes');
    }
    commands.push(`/ip firewall nat add chain=dstnat protocol=udp src-address=!${MANAGER_VPN_SUBNET} dst-port=53 action=redirect to-ports=53 comment="mkt-dns-enforce-udp"`);
    commands.push(`/ip firewall nat add chain=dstnat protocol=tcp src-address=!${MANAGER_VPN_SUBNET} dst-port=53 action=redirect to-ports=53 comment="mkt-dns-enforce-tcp"`);
    commands.push(`/ip firewall filter add chain=forward protocol=tcp src-address=!${MANAGER_VPN_SUBNET} dst-port=853 action=drop comment="mkt-block-dot-tcp"`);
    commands.push(`/ip firewall filter add chain=forward protocol=udp src-address=!${MANAGER_VPN_SUBNET} dst-port=853 action=drop comment="mkt-block-dot-udp"`);
    for (const domain of DOH_DOMAINS) {
      commands.push(`/ip dns static add name="${domain}" address=${DNS_BLOCK_ADDRESS} ttl=1d comment="mkt-block-doh"`);
      commands.push(`/ip dns static add name="www.${domain}" address=${DNS_BLOCK_ADDRESS} ttl=1d comment="mkt-block-doh"`);
    }
  }
  else if (!isManagedDnsProfile) {
    if (currentServers.length === 0) {
      commands.push(`/ip dns set servers="${DEFAULT_NEUTRAL_DNS}" allow-remote-requests=yes`);
    } else {
      commands.push('/ip dns set allow-remote-requests=yes');
    }
  }

  commands.push('/ip dns cache flush');
  await execCommands(device, commands, CONTENT_FILTER_TIMEOUT);
}

async function setCategoryBlock(device, category, enabled) {
  const domains = DOMAIN_LISTS[category];
  if (!domains) throw new Error(`Categoria inválida: ${category}`);
  const tag = `mkt-block-${category}`;

  if (!enabled) {
    await execCommands(device, [
      `/ip dns static remove [find comment="${tag}"]`,
      `/ip dns cache flush`,
    ], SSH_SCRIPT_TIMEOUT);
    await syncContentEnforcement(device);
    return { success: true, category, enabled, count: 0 };
  }

  // Manda cada entrada diretamente via execCommands (mesma conexão SSH reutilizada).
  // Evita o execScript/foreach que quebra porque \r\n dentro de source="" é cortado
  // pelo SSH exec antes de chegar no RouterOS.
  const cmds = [`/ip dns static remove [find comment="${tag}"]`];
  for (const domain of domains) {
    cmds.push(`/ip dns static add name="${domain}" address=${DNS_BLOCK_ADDRESS} ttl=1d comment="${tag}"`);
    cmds.push(`/ip dns static add name="www.${domain}" address=${DNS_BLOCK_ADDRESS} ttl=1d comment="${tag}"`);
  }
  cmds.push(`/ip dns cache flush`);

  await execCommands(device, cmds, SSH_SCRIPT_TIMEOUT);
  await syncContentEnforcement(device);
  return { success: true, category, enabled, count: domains.length };
}

async function applyCategories(device, categories) {
  const commands = [
    REMOVE_CATEGORY_BLOCKS_CMD,
  ];

  for (const [cat, enabled] of Object.entries(categories || {})) {
    if (!enabled || !DOMAIN_LISTS[cat]) continue;
    const tag = `mkt-block-${cat}`;
    for (const domain of DOMAIN_LISTS[cat]) {
      commands.push(`/ip dns static add name="${domain}" address=${DNS_BLOCK_ADDRESS} ttl=1d comment="${tag}"`);
      commands.push(`/ip dns static add name="www.${domain}" address=${DNS_BLOCK_ADDRESS} ttl=1d comment="${tag}"`);
    }
  }

  commands.push('/ip dns cache flush');
  await execCommands(device, commands, CONTENT_FILTER_TIMEOUT);
  await syncContentEnforcement(device);
  return { success: true };
}

// Domínios manuais (tag: mkt-block-custom)
async function getCustomBlocks(device) {
  const cmd = ':foreach r in=[/ip dns static find comment="mkt-block-custom"] do={ :put [/ip dns static get $r name] }';
  const results = await execCommands(device, [cmd]);
  const all = (results[0]?.stdout || '').split('\n').filter(Boolean);
  // Remove duplicatas www.
  return [...new Set(all.map(d => d.replace(/^www\./, '')))];
}

async function addCustomBlock(device, domain) {
  const clean = assertDomain(domain);
  const cmds = [
    `/ip dns static add name="${clean}" address=${DNS_BLOCK_ADDRESS} ttl=1d comment="mkt-block-custom"`,
    `/ip dns static add name="www.${clean}" address=${DNS_BLOCK_ADDRESS} ttl=1d comment="mkt-block-custom"`,
    '/ip dns cache flush',
  ];
  await execCommands(device, cmds);
  await syncContentEnforcement(device);
  return { success: true, domain: clean };
}

async function removeCustomBlock(device, domain) {
  const clean = assertDomain(domain);
  const cmds = [
    `/ip dns static remove [find name="${clean}" comment="mkt-block-custom"]`,
    `/ip dns static remove [find name="www.${clean}" comment="mkt-block-custom"]`,
    '/ip dns cache flush',
  ];
  await execCommands(device, cmds);
  await syncContentEnforcement(device);
  return { success: true };
}

// ============================================================
// FIREWALL COMPLETO - Leitura e escrita
// ============================================================

async function getFullFirewall(device) {
  const cmds = [
    // Filter rules
    ':foreach r in=[/ip firewall filter find] do={ :put ([/ip firewall filter get $r chain]."||".[/ip firewall filter get $r action]."||".[/ip firewall filter get $r protocol]."||".[/ip firewall filter get $r src-address]."||".[/ip firewall filter get $r dst-address]."||".[/ip firewall filter get $r dst-port]."||".[/ip firewall filter get $r comment]."||".[/ip firewall filter get $r disabled]) }',
    // NAT rules
    ':foreach r in=[/ip firewall nat find] do={ :put ([/ip firewall nat get $r chain]."||".[/ip firewall nat get $r action]."||".[/ip firewall nat get $r protocol]."||".[/ip firewall nat get $r src-address]."||".[/ip firewall nat get $r dst-address]."||".[/ip firewall nat get $r dst-port]."||".[/ip firewall nat get $r to-addresses]."||".[/ip firewall nat get $r to-ports]."||".[/ip firewall nat get $r comment]."||".[/ip firewall nat get $r disabled]) }',
    // Address lists
    ':foreach r in=[/ip firewall address-list find] do={ :put ([/ip firewall address-list get $r list]."||".[/ip firewall address-list get $r address]."||".[/ip firewall address-list get $r comment]) }',
  ];
  const results = await execCommands(device, cmds);

  const parseFilter = (line) => {
    const [chain,action,protocol,srcAddr,dstAddr,dstPort,comment,disabled] = line.split('||');
    return { chain,action,protocol:protocol||'any',srcAddr:srcAddr||'',dstAddr:dstAddr||'',dstPort:dstPort||'',comment:comment||'',disabled:disabled==='true' };
  };
  const parseNat = (line) => {
    const [chain,action,protocol,srcAddr,dstAddr,dstPort,toAddr,toPort,comment,disabled] = line.split('||');
    return { chain,action,protocol:protocol||'any',srcAddr:srcAddr||'',dstAddr:dstAddr||'',dstPort:dstPort||'',toAddr:toAddr||'',toPort:toPort||'',comment:comment||'',disabled:disabled==='true' };
  };
  const parseAddrList = (line) => {
    const [list,address,comment] = line.split('||');
    return { list,address,comment:comment||'' };
  };

  return {
    filter: (results[0]?.stdout||'').split('\n').filter(Boolean).map(parseFilter),
    nat:    (results[1]?.stdout||'').split('\n').filter(Boolean).map(parseNat),
    addressList: (results[2]?.stdout||'').split('\n').filter(Boolean).map(parseAddrList),
  };
}

async function addFilterRule(device, rule) {
  const { chain='input', action='drop', protocol, srcAddr, dstAddr, dstPort, comment='mkt-manager' } = rule;
  const safeChain = ['input', 'forward', 'output'].includes(chain) ? chain : 'input';
  const safeAction = ['accept', 'drop', 'reject', 'fasttrack-connection'].includes(action) ? action : 'drop';
  let cmd = `/ip firewall filter add chain=${chain} action=${action}`;
  cmd = `/ip firewall filter add chain=${safeChain} action=${safeAction}`;
  if (protocol && protocol !== 'any') cmd += ` protocol=${assertProtocol(protocol)}`;
  if (srcAddr)  cmd += ` src-address=${assertIPv4OrCIDR(srcAddr, 'srcAddr')}`;
  if (dstAddr)  cmd += ` dst-address=${assertIPv4OrCIDR(dstAddr, 'dstAddr')}`;
  if (dstPort)  cmd += ` dst-port=${assertPortList(dstPort)}`;
  if (comment)  cmd += ` comment="${escapeRouterOSString(assertSafeText(comment, 'comment', 80))}"`;
  await execCommands(device, [cmd]);
  return { success: true };
}

async function removeFilterRule(device, index) {
  // Remove pela posição (0-indexed) — busca pela lista e remove pelo número
  const cmd = `/ip firewall filter remove [find][${index}]`;
  await execCommands(device, [cmd]);
  return { success: true };
}

async function toggleFilterRule(device, index, disabled) {
  const cmd = `/ip firewall filter set [find][${index}] disabled=${disabled ? 'yes' : 'no'}`;
  await execCommands(device, [cmd]);
  return { success: true };
}

async function addNatRule(device, rule) {
  const { chain='dstnat', action='dst-nat', protocol, srcAddr, dstAddr, dstPort, toAddr, toPort, comment='mkt-manager' } = rule;
  const safeChain = ['dstnat', 'srcnat'].includes(chain) ? chain : 'dstnat';
  const safeAction = ['dst-nat', 'src-nat', 'masquerade', 'redirect'].includes(action) ? action : 'dst-nat';
  let cmd = `/ip firewall nat add chain=${safeChain} action=${safeAction}`;
  if (protocol && protocol !== 'any') cmd += ` protocol=${assertProtocol(protocol)}`;
  if (srcAddr)  cmd += ` src-address=${assertIPv4OrCIDR(srcAddr, 'srcAddr')}`;
  if (dstAddr)  cmd += ` dst-address=${assertIPv4OrCIDR(dstAddr, 'dstAddr')}`;
  if (dstPort)  cmd += ` dst-port=${assertPortList(dstPort)}`;
  if (toAddr)   cmd += ` to-addresses=${assertIPv4OrCIDR(toAddr, 'toAddr')}`;
  if (toPort)   cmd += ` to-ports=${assertPortList(toPort, 'toPort')}`;
  if (comment)  cmd += ` comment="${escapeRouterOSString(assertSafeText(comment, 'comment', 80))}"`;
  await execCommands(device, [cmd]);
  return { success: true };
}

async function removeNatRule(device, index) {
  await execCommands(device, [`/ip firewall nat remove [find][${index}]`]);
  return { success: true };
}

async function addAddressListEntry(device, { list, address, comment='' }) {
  const safeList = assertListName(list);
  const safeAddress = assertIPv4OrCIDR(address);
  const safeComment = comment ? escapeRouterOSString(assertSafeText(comment, 'comment', 80)) : '';
  await execCommands(device, [`/ip firewall address-list add list="${safeList}" address="${safeAddress}" comment="${safeComment}"`]);
  return { success: true };
}

async function removeAddressListEntry(device, { list, address }) {
  const safeList = assertListName(list);
  const safeAddress = assertIPv4OrCIDR(address);
  await execCommands(device, [`/ip firewall address-list remove [find list="${safeList}" address="${safeAddress}"]`]);
  return { success: true };
}

// ============================================================
// WIFI
// ============================================================

async function getWifiNetworks(device) {
  const cmds = [
    ':do { :foreach i in=[/interface wifi find] do={ :put ([/interface wifi get $i name]."||".[/interface wifi get $i ssid]."||".[/interface wifi get $i channel]."||".[/interface wifi get $i disabled]."||wifi) } } on-error={ }',
    ':foreach i in=[/interface wireless find] do={ :put ([/interface wireless get $i name]."||".[/interface wireless get $i ssid]."||".[/interface wireless get $i band]."||".[/interface wireless get $i frequency]."||".[/interface wireless get $i disabled]."||".[/interface wireless get $i mode]."||".[/interface wireless get $i security-profile]) }',
    ':foreach p in=[/interface wireless security-profiles find] do={ :put ([/interface wireless security-profiles get $p name]."||".[/interface wireless security-profiles get $p authentication-types]."||".[/interface wireless security-profiles get $p wpa2-pre-shared-key]) }',
  ];
  const results = await execCommands(device, cmds);
  const wifiWave2 = (results[0]?.stdout||'').split('\n').filter(Boolean).map(l => {
    const [name,ssid,channel,disabled,type] = l.split('||');
    return { name,ssid,band:channel,frequency:'',disabled:disabled==='true',mode:type,secProfile:'' };
  });
  const legacyWireless = (results[1]?.stdout||'').split('\n').filter(Boolean).map(l => {
    const [name,ssid,band,frequency,disabled,mode,secProfile] = l.split('||');
    return { name,ssid,band,frequency,disabled:disabled==='true',mode,secProfile };
  });
  const profiles = (results[2]?.stdout||'').split('\n').filter(Boolean).map(l => {
    const [name,authTypes,password] = l.split('||');
    return { name,authTypes,password };
  });
  const networks = [...wifiWave2, ...legacyWireless];
  return { networks, profiles };
}

async function getConnectedClients(device) {
  const cmds = [
    ':do { :foreach c in=[/interface wifi registration-table find] do={ :put ([/interface wifi registration-table get $c mac-address]."||".[/interface wifi registration-table get $c interface]."||".[/interface wifi registration-table get $c signal]."||".[/interface wifi registration-table get $c tx-rate]."||".[/interface wifi registration-table get $c rx-rate]."||".[/interface wifi registration-table get $c uptime]) } } on-error={ }',
    ':foreach c in=[/interface wireless registration-table find] do={ :put ([/interface wireless registration-table get $c mac-address]."||".[/interface wireless registration-table get $c interface]."||".[/interface wireless registration-table get $c signal-strength]."||".[/interface wireless registration-table get $c tx-rate]."||".[/interface wireless registration-table get $c rx-rate]."||".[/interface wireless registration-table get $c uptime]) }',
    ':foreach a in=[/ip arp find] do={ :put ([/ip arp get $a mac-address]."||".[/ip arp get $a address]."||".[/ip arp get $a interface]) }',
    ':foreach l in=[/ip dhcp-server lease find] do={ :put ([/ip dhcp-server lease get $l mac-address]."||".[/ip dhcp-server lease get $l address]."||".[/ip dhcp-server lease get $l host-name]."||".[/ip dhcp-server lease get $l status]) }',
  ];
  const results = await execCommands(device, cmds);
  const wifiWave2 = (results[0]?.stdout||'').split('\n').filter(Boolean).map(l => {
    const [mac,iface,signal,txRate,rxRate,uptime] = l.split('||');
    return { mac,interface:iface,signal,txRate,rxRate,uptime };
  });
  const legacyWireless = (results[1]?.stdout||'').split('\n').filter(Boolean).map(l => {
    const [mac,iface,signal,txRate,rxRate,uptime] = l.split('||');
    return { mac,interface:iface,signal,txRate,rxRate,uptime };
  });
  const wireless = [...wifiWave2, ...legacyWireless];
  const arpMap = {};
  (results[2]?.stdout||'').split('\n').filter(Boolean).forEach(l => {
    const [mac,ip] = l.split('||'); if (mac&&ip) arpMap[mac.toLowerCase()] = ip;
  });
  const dhcpMap = {};
  (results[3]?.stdout||'').split('\n').filter(Boolean).forEach(l => {
    const [mac,ip,hostname,status] = l.split('||');
    if (mac) dhcpMap[mac.toLowerCase()] = { ip,hostname,status };
  });
  const clients = wireless.map(c => {
    const k = (c.mac||'').toLowerCase();
    return { ...c, ip: arpMap[k]||dhcpMap[k]?.ip||'—', hostname: dhcpMap[k]?.hostname||'—' };
  });
  const dhcpLeases = (results[3]?.stdout||'').split('\n').filter(Boolean).map(l => {
    const [mac,ip,hostname,status] = l.split('||');
    return { mac,ip,hostname,status };
  });
  return { wireless: clients, dhcpLeases };
}

async function createWifiNetwork(device, { ssid, password, band, frequency, disabled }) {
  const safeSsid = escapeRouterOSString(assertSafeText(ssid, 'ssid', 32));
  const safePassword = escapeRouterOSString(password);
  const safeBand = band ? normalizeText(band, 32) : '';
  const safeFrequency = frequency ? normalizeText(frequency, 16) : '';
  const profileName = `sp-${safeSsid.replace(/[^a-zA-Z0-9]/g,'-').substring(0,20)}`;
  const cmds = [
    `/interface wireless security-profiles remove [find name="${profileName}"]`,
    `/interface wireless security-profiles add name="${profileName}" mode=dynamic-keys authentication-types=wpa2-psk wpa2-pre-shared-key="${safePassword}"`,
    ':put [/interface wireless get [find][0] name]',
  ];
  const results = await execCommands(device, cmds);
  const ifaceName = results[2]?.stdout?.trim() || 'wlan1';
  await execCommands(device, [
    `/interface wireless set [find name="${ifaceName}"] ssid="${safeSsid}" security-profile="${profileName}" ${safeBand?`band=${safeBand}`:''} ${safeFrequency&&safeFrequency!=='auto'?`frequency=${safeFrequency}`:''} disabled=${disabled?'yes':'no'} mode=ap-bridge`,
  ]);
  return { success: true, message: `Rede WiFi "${safeSsid}" configurada em ${ifaceName}` };
}

async function setWifiEnabled(device, ifaceName, enabled) {
  const safeIface = assertSafeText(ifaceName, 'ifaceName', 32);
  await execCommands(device, [`/interface wireless set [find name="${safeIface}"] disabled=${enabled?'no':'yes'}`]);
  return { success: true };
}

module.exports = {
  DNS_FILTER_PROFILES,
  DOMAIN_LISTS,
  getDnsFilterStatus,
  applyDnsFilterProfile,
  getCategoryStatus, setCategoryBlock, applyCategories,
  getCustomBlocks, addCustomBlock, removeCustomBlock,
  getFullFirewall, addFilterRule, removeFilterRule, toggleFilterRule,
  addNatRule, removeNatRule,
  addAddressListEntry, removeAddressListEntry,
  getWifiNetworks, getConnectedClients, createWifiNetwork, setWifiEnabled,
};
