// services/scriptGenerator.js
require('dotenv').config();

const VPS_IP    = process.env.VPN_SERVER_PUBLIC_IP || '147.93.70.206';
const VPS_PORT  = process.env.VPN_SERVER_PORT      || '1194';
const VPS_PROTO = process.env.VPN_SERVER_PROTO     || 'tcp';

function maskToPrefix(mask) {
  const map = {
    '255.0.0.0': 8,
    '255.128.0.0': 9,
    '255.192.0.0': 10,
    '255.224.0.0': 11,
    '255.240.0.0': 12,
    '255.248.0.0': 13,
    '255.252.0.0': 14,
    '255.254.0.0': 15,
    '255.255.0.0': 16,
    '255.255.128.0': 17,
    '255.255.192.0': 18,
    '255.255.224.0': 19,
    '255.255.240.0': 20,
    '255.255.248.0': 21,
    '255.255.252.0': 22,
    '255.255.254.0': 23,
    '255.255.255.0': 24,
    '255.255.255.128': 25,
    '255.255.255.192': 26,
    '255.255.255.224': 27,
    '255.255.255.240': 28,
    '255.255.255.248': 29,
    '255.255.255.252': 30,
  };
  return map[String(mask || '').trim()] || 24;
}

const VPN_MASK = process.env.VPN_SUBNET_MASK || '255.255.255.0';
const VPN_CIDR =
  process.env.VPN_MANAGER_SOURCE_CIDR ||
  process.env.VPN_SUBNET_CIDR ||
  (String(process.env.VPN_SUBNET || '10.99.0.0').includes('/')
    ? String(process.env.VPN_SUBNET)
    : `${String(process.env.VPN_SUBNET || '10.99.0.0')}/${maskToPrefix(VPN_MASK)}`);
const VPN_PREFIX = Number(String(VPN_CIDR).split('/')[1] || 24);
const { assertPassword, assertUsername, escapeRouterOSString } = require('../utils/security');

function generateScript(device) {
  const user    = device.ovpn_user;
  const pass    = device.ovpn_pass;
  const vpnIp   = device.vpn_ip || '';
  const devName = (device.name || 'MKT').replace(/[^a-zA-Z0-9_-]/g, '_').substring(0, 32);
  const managerSourceCidr = VPN_CIDR;
  const now     = new Date().toLocaleString('pt-BR');

  // Usuário dedicado pra aplicação — NUNCA mexe no usuário do dono
  // IMPORTANTE: não use device.ssh_user aqui (pode ser "admin" do cliente).
  const appUser = assertUsername(device.ssh_user || '', 'ssh_user');
  const appPass = assertPassword(device.ssh_pass || '', 'ssh_pass', 1, 128);

  // Validações
  if (!user || !pass) throw new Error('ovpn_user e ovpn_pass são obrigatórios para gerar o script');
  if (!vpnIp)         throw new Error('vpn_ip não foi alocado para este dispositivo');

  return `# ============================================================
# MKT-CONTROLE - Script de Conexao VPN
# Dispositivo : ${device.name}
# Unidade     : ${device.unit || 'N/A'} / ${device.location || 'N/A'}
# IP VPN      : ${vpnIp}
# VPS         : ${VPS_IP}:${VPS_PORT}/${VPS_PROTO}
# Gerado em   : ${now}
# ============================================================
# INSTRUCOES:
#   1. Abra o Winbox > New Terminal
#   2. Copie TODO o conteudo abaixo e cole no terminal
#   3. Aguarde a mensagem "VPN CONECTADA COM SUCESSO"
# ============================================================

# --- Habilita servicos necessarios ---
/ip service set ssh   port=22   address="" disabled=no
/ip service set api   port=8728 address="" disabled=no
/ip service set winbox port=8291 disabled=no
:do { /ip ssh set strong-crypto=yes } on-error={ :put "AVISO: Nao foi possivel ativar strong-crypto no SSH" }
:do { /ip ssh set always-allow-password-login=yes } on-error={ :put "AVISO: Nao foi possivel habilitar password login no SSH" }
:do { /ip service disable ssh } on-error={ }
:delay 3
:do { /ip service enable ssh } on-error={ }

# --- Habilita interface web (compatibilidade com navegador/app) ---
/ip service set www port=80 address="" disabled=no
:do { /ip service set www-ssl port=443 address="" disabled=yes } on-error={ }
:do { /ip service disable www } on-error={ }
:delay 2
:do { /ip service enable www } on-error={ }

# --- Cria usuario exclusivo (nao toca no seu admin) ---
:if ([:len [/user find name="${escapeRouterOSString(appUser)}"]] > 0) do={ /user remove [find name="${escapeRouterOSString(appUser)}"] }
/user add name="${escapeRouterOSString(appUser)}" password="${escapeRouterOSString(appPass)}" group=full comment="mkt-controle"

# --- Remove regras antigas do manager (evita duplicata) ---
/ip firewall filter remove [find comment="mkt-mgr-icmp"]
/ip firewall filter remove [find comment="mkt-mgr-ssh"]
/ip firewall filter remove [find comment="mkt-mgr-api"]
/ip firewall filter remove [find comment="mkt-mgr-web"]
/ip firewall filter remove [find comment="mkt-mgr-vpn-out"]

# --- Adiciona regras de firewall para a subnet VPN ---
/ip firewall filter add chain=input protocol=icmp src-address=${managerSourceCidr} action=accept comment="mkt-mgr-icmp"
/ip firewall filter add chain=input protocol=tcp src-address=${managerSourceCidr} dst-port=22 action=accept comment="mkt-mgr-ssh"
/ip firewall filter add chain=input protocol=tcp src-address=${managerSourceCidr} dst-port=8728 action=accept comment="mkt-mgr-api"
/ip firewall filter add chain=input protocol=tcp src-address=${managerSourceCidr} dst-port=80,443 action=accept comment="mkt-mgr-web"
/ip firewall filter add chain=forward src-address=${managerSourceCidr} action=accept comment="mkt-mgr-forward-vpn"
:do { /ip firewall filter move [find comment="mkt-mgr-web"] destination=0 } on-error={ }
:do { /ip firewall filter move [find comment="mkt-mgr-api"] destination=0 } on-error={ }
:do { /ip firewall filter move [find comment="mkt-mgr-ssh"] destination=0 } on-error={ }
:do { /ip firewall filter move [find comment="mkt-mgr-icmp"] destination=0 } on-error={ }
:do { /ip firewall filter move [find comment="mkt-mgr-forward-vpn"] destination=0 } on-error={ }
/ip firewall filter add chain=output protocol=tcp  dst-address=${VPS_IP}/32 dst-port=${VPS_PORT} action=accept comment="mkt-mgr-vpn-out"

# --- Rota estatica para o VPS (garante saida correta) ---
/ip route remove [find comment="mkt-mgr-route"]
:do {
  /ip route add dst-address=${VPS_IP}/32 gateway=[/ip route get [find dst-address="0.0.0.0/0" distance=1] gateway] distance=1 comment="mkt-mgr-route"
} on-error={ :put "AVISO: Rota para VPS ja existe ou gateway nao encontrado, continuando..." }


# --- Configura cliente OpenVPN (RouterOS 6.49 compatível) ---
/interface ovpn-client remove [find name="ovpn-manager"]
/interface ovpn-client add name="ovpn-manager" connect-to="${VPS_IP}" port=${VPS_PORT} mode=ip user="${escapeRouterOSString(user)}" password="${escapeRouterOSString(pass)}" auth=sha1 cipher=aes256 certificate=none verify-server-certificate=no use-peer-dns=no add-default-route=no disabled=no comment="mkt-controle"

/system identity set name="${devName}"
/system ntp client set enabled=yes primary-ntp=200.160.7.186 secondary-ntp=201.49.148.135

# --- Limpa regras antigas de mapeamento virtual (serao recriadas pelo backend, por tenant, sem conflito) ---
/ip firewall nat remove [find comment~"^mkt-mgr-vmap-"]
/ip firewall nat remove [find comment~"^mkt-mgr-vpn-to-lan-"]
/ip firewall filter remove [find comment="mkt-mgr-forward-vpn"]
/ip firewall filter add chain=forward src-address=${managerSourceCidr} action=accept comment="mkt-mgr-forward-vpn"
:do { /ip firewall filter move [find comment="mkt-mgr-forward-vpn"] destination=0 } on-error={ }
:put "Regras virtuais serao sincronizadas automaticamente pelo backend (IPAM multi-tenant)."

# --- Verifica conexao (aguarda 20s) ---
:put "Aguardando conexao VPN..."
:delay 20s
:if ([:len [/interface ovpn-client find name="ovpn-manager" running=yes]] > 0) do={
  :local vpnAddr [/ip address get [find interface="ovpn-manager"] address]
  :put "======================================"
  :put "=== VPN CONECTADA COM SUCESSO!    ==="
  :put ("=== IP VPN obtido: " . $vpnAddr . " ===")
  :put ("=== IP esperado  : ${vpnIp}/${VPN_PREFIX}   ===")
  :put "======================================"
} else={
  :put "======================================"
  :put "=== FALHA NA CONEXAO VPN          ==="
  :put "=== Verifique: /log print         ==="
  :put "=== Filtre por: topics~ovpn       ==="
  :put "======================================"
}
`;
}

module.exports = { generateScript };
