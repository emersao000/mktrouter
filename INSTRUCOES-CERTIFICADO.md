# Como conectar o MikroTik via OpenVPN com Certificado

## Pré-requisitos
- VPS com OpenVPN rodando (porta 1194 TCP)
- Arquivo `client.ovpn` gerado na VPS
- Acesso ao MikroTik via Winbox ou SSH

## Passo 1 — Configurar o backend

1. Renomeie `backend/.env.example` para `backend/.env`
2. Preencha o `VPN_SERVER_PUBLIC_IP` com seu IP
3. **Coloque o arquivo `client.ovpn` em `backend/data/client.ovpn`**

```bash
cp /caminho/do/client.ovpn backend/data/client.ovpn
```

## Passo 2 — Cadastrar o MikroTik no sistema

- **Nome**: nome da unidade
- **IP**: IP LAN do MikroTik (ex: `192.168.1.1`) — usado só para SSH depois que conectar na VPN
- **Usuário/Senha OpenVPN**: o sistema gera automaticamente

## Passo 3 — Gerar o script

No sistema, clique em "Gerar Script" para o dispositivo.
O sistema vai retornar:
- O **script RouterOS** para copiar no MikroTik
- Os **3 arquivos de certificado** para baixar

## Passo 4 — Enviar certificados para o MikroTik

Baixe os 3 arquivos gerados e envie via Winbox:
- Abra **Winbox > Files**
- Arraste os 3 arquivos para a janela Files

Ou via SCP (se SSH estiver ativo):
```bash
scp vpn-ca-UNIDADE.crt admin@192.168.1.1:/
scp vpn-client-UNIDADE.crt admin@192.168.1.1:/
scp vpn-client-UNIDADE.key admin@192.168.1.1:/
```

## Passo 5 — Rodar o script no MikroTik

No Winbox: **New Terminal** → cole o script → Enter

O script vai:
1. Verificar se os 3 arquivos estão em Files
2. Importar os certificados
3. Criar a interface `ovpn-manager`
4. Conectar na VPS
5. Reportar o IP VPN obtido

## Passo 6 — Atualizar o IP do dispositivo

Após o MikroTik conectar, ele vai ganhar um IP VPN (ex: `10.99.0.x`).
Atualize o campo **IP** do dispositivo no sistema para esse IP VPN.
O backend vai passar a monitorar via VPN.

## Verificar no MikroTik

```
/interface ovpn-client print
/log print where topics~"ovpn"
/ip address print where interface="ovpn-manager"
```
