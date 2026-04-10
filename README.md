# 🌐 MikroTik Manager — OpenVPN Network

Sistema completo de gerenciamento de MikroTiks via OpenVPN.

```
Notebook (React + Node) ─→ VPS (OpenVPN Server) ─→ MikroTiks das Academias
```

---

## 🗂 Estrutura do Projeto

```
mikrotik-manager/
├── backend/                  # Node.js + Express + SQLite
│   ├── server.js             # Servidor principal + WebSocket
│   ├── database.js           # SQLite (better-sqlite3, Node 18)
│   ├── routes/
│   │   ├── devices.js        # CRUD de dispositivos
│   │   ├── monitoring.js     # Métricas e dashboard
│   │   └── scripts.js        # Geração de scripts RouterOS
│   ├── services/
│   │   ├── mikrotikSSH.js    # Conexão SSH com MikroTik
│   │   ├── monitorService.js # Polling em background
│   │   └── scriptGenerator.js # Script RouterOS completo
│   ├── data/                 # SQLite DB (criado automaticamente)
│   ├── .env.example          # Copie para .env
│   └── package.json
├── frontend/                 # React + Vite + Recharts
│   ├── src/
│   │   ├── App.jsx           # Layout + sidebar + WS
│   │   ├── pages/
│   │   │   ├── Dashboard.jsx # Gráficos em tempo real
│   │   │   ├── Devices.jsx   # Lista de MikroTiks
│   │   │   └── Scripts.jsx   # Geração bulk de scripts
│   │   ├── components/
│   │   │   ├── AddDeviceWizard.jsx  # Wizard multi-step
│   │   │   └── DeviceDetail.jsx     # Detalhe + histórico
│   │   ├── hooks/
│   │   │   └── useWebSocket.js      # WS com auto-reconexão
│   │   └── index.css         # Tema NOC dark
│   ├── .env.example
│   └── package.json
└── README.md
```

---

## 🚀 Instalação Rápida

### 1. Backend

```bash
cd backend
cp .env.example .env
# Edite o .env com suas configurações
nano .env

npm install
npm start
# ou: npm run dev (com auto-reload)
```

### 2. Frontend

```bash
cd frontend
cp .env.example .env
# Edite se necessário (padrão aponta para localhost:3001)

npm install
npm run dev
```

Acesse: **http://localhost:5173**

---

## ⚙️ Configuração do .env (Backend)

```env
# OBRIGATÓRIO - IP público do seu VPS
VPN_SERVER_PUBLIC_IP=12.34.56.78

# Porta do OpenVPN (padrão 1194)
VPN_SERVER_PORT=1194
VPN_SERVER_PROTO=tcp

# Subnet OpenVPN (padrão: 10.99.0.0/24)
VPN_SUBNET=10.99.0.0
VPN_SERVER_VPN_IP=10.99.0.1

# Intervalo de monitoramento em segundos
MONITOR_INTERVAL=30
```

---

## 🖥 Configuração do VPS (OpenVPN Server)

### Instalar OpenVPN no VPS (Ubuntu/Debian)

```bash
apt update && apt install -y openvpn easy-rsa

# Setup PKI
make-cadir /etc/openvpn/easy-rsa
cd /etc/openvpn/easy-rsa
./easyrsa init-pki
./easyrsa build-ca nopass
./easyrsa gen-dh
./easyrsa build-server-full server nopass
./easyrsa gen-crl
```

### Configuração `/etc/openvpn/server.conf`

```conf
port 1194
proto tcp
dev tun

ca   /etc/openvpn/easy-rsa/pki/ca.crt
cert /etc/openvpn/easy-rsa/pki/issued/server.crt
key  /etc/openvpn/easy-rsa/pki/private/server.key
dh   /etc/openvpn/easy-rsa/pki/dh.pem

# Subnet VPN - 10.99.0.0/24
server 10.99.0.0 255.255.255.0

# Autenticação por usuário/senha
plugin /usr/lib/openvpn/openvpn-plugin-auth-pam.so login
verify-client-cert none
username-as-common-name

ifconfig-pool-persist /var/log/openvpn/ipp.txt
keepalive 10 120
cipher AES-128-CBC
auth SHA1
persist-key
persist-tun
status /var/log/openvpn/openvpn-status.log
verb 3

# Não redireciona rota default (MikroTik mantém internet)
# push "redirect-gateway def1 bypass-dhcp"
push "route 10.0.0.0 255.0.0.0"
```

### Adicionar usuários VPN

```bash
# Cada MikroTik precisa de um usuário
# Usando autenticação PAM (usuários do sistema Linux)
useradd -M -s /usr/sbin/nologin unit_centro
echo "unit_centro:senha_segura" | chpasswd

useradd -M -s /usr/sbin/nologin unit_norte
echo "unit_norte:senha_outra" | chpasswd

# Iniciar OpenVPN
systemctl enable openvpn@server
systemctl start openvpn@server
```

### Liberar firewall no VPS

```bash
ufw allow 1194/tcp
ufw allow 22/tcp
# IP Forward
echo 'net.ipv4.ip_forward=1' >> /etc/sysctl.conf
sysctl -p

# NAT
iptables -t nat -A POSTROUTING -s 10.99.0.0/24 -o eth0 -j MASQUERADE
```

---

## 📜 Script MikroTik Gerado

O script RouterOS gerado pelo sistema faz:

1. ✅ **Detecta o gateway da LAN automaticamente** (sem configuração manual)
2. 🗑 **Remove WireGuard** (interfaces + peers)
3. 🗑 **Remove outros clientes VPN** (PPTP, L2TP, SSTP, EoIP, IPIP, GRE)
4. 🔥 **Limpa regras de firewall** relacionadas a VPNs antigas
5. 🔓 **Libera porta OpenVPN** no firewall (INPUT, OUTPUT, FORWARD)
6. 🛣 **Adiciona rota** para o VPS via gateway da LAN (evita loop)
7. 🌐 **Configura cliente OpenVPN** com suas credenciais
8. ✔ **Verifica a conexão** após 15 segundos
9. 🏷 **Define identidade** do dispositivo

> ⚠️ O script **NÃO remove** configurações de LAN, bridge, DHCP ou rotas de internet. O MikroTik continua funcionando normalmente.

### Como aplicar o script:

**Via SSH:**
```bash
ssh admin@192.168.1.1
# Cole o conteúdo do script no terminal
```

**Via Winbox:**
1. New Terminal
2. Cole o script
3. Pressione Enter

**Via import:**
1. Suba o arquivo `.rsc` via Files
2. `System → Scripts → Import`

---

## 📊 Funcionalidades

| Feature | Descrição |
|---------|-----------|
| Dashboard | Gráficos CPU/RAM em tempo real com Recharts |
| Monitoramento | Polling automático a cada 30s via SSH |
| WebSocket | Status online/offline instantâneo |
| Multi-Step Wizard | Adicionar dispositivos em 4 passos |
| Script Generator | Script RouterOS completo e robusto |
| Bulk Scripts | Gerar para todos de uma vez |
| Histórico | Últimas 7 dias de métricas no SQLite |
| Alertas | Notificações em tempo real de offline |
| Eventos | Log completo de mudanças de status |

---

## 🔌 API Endpoints

| Método | Rota | Descrição |
|--------|------|-----------|
| GET | `/api/devices` | Lista dispositivos |
| POST | `/api/devices` | Cria dispositivo |
| PUT | `/api/devices/:id` | Atualiza |
| DELETE | `/api/devices/:id` | Remove |
| POST | `/api/devices/:id/test` | Testa SSH |
| POST | `/api/devices/:id/poll` | Poll imediato |
| GET | `/api/monitoring/dashboard` | Stats geral |
| GET | `/api/monitoring/:id/metrics` | Histórico |
| POST | `/api/scripts/generate/:id` | Gera script |
| POST | `/api/scripts/generate-bulk` | Gera em lote |
| WS | `ws://localhost:3001/ws` | Tempo real |

---

## 🏗 Diagrama de Rede

```
┌─────────────────────────────────────────────────────────────────┐
│  Seu Notebook (Casa)                                             │
│  ┌─────────────┐  ┌──────────────┐                             │
│  │  React UI   │  │  Node.js     │                             │
│  │  :5173      │◄─│  Backend     │                             │
│  └─────────────┘  │  :3001       │                             │
│                   └──────┬───────┘                             │
└──────────────────────────┼──────────────────────────────────────┘
                           │ SSH via OpenVPN
                           ▼
┌──────────────────────────────────────────────────┐
│  VPS (Internet)                                   │
│  OpenVPN Server :1194                             │
│  VPN IP: 10.99.0.1                                │
│  Subnet: 10.99.0.0/24                             │
└──────────────────┬───────────────────────────────┘
                   │ OpenVPN Tunnel
        ┌──────────┼──────────┐
        ▼          ▼          ▼
  ┌───────────┐ ┌───────────┐ ┌───────────┐
  │ MikroTik  │ │ MikroTik  │ │ MikroTik  │
  │ Unid. 1   │ │ Unid. 2   │ │ Unid. N   │
  │ 10.99.0.2 │ │ 10.99.0.3 │ │ 10.99.0.X │
  └───────────┘ └───────────┘ └───────────┘
```

---

## 🛠 Requisitos

- Node.js 18+
- npm 8+
- Acesso SSH aos MikroTiks
- VPS com OpenVPN Server configurado
- MikroTik RouterOS 6.x ou 7.x

---

## 📝 Notas

- O banco SQLite é criado automaticamente em `backend/data/mikrotik.db`
- Métricas são mantidas por 7 dias e limpas automaticamente
- O WebSocket reconecta automaticamente com backoff exponencial
- SSH usa múltiplos algoritmos para compatibilidade com RouterOS antigo
#   m k t r o u t e r  
 