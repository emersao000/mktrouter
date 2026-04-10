#!/bin/bash
# ============================================
# MIKROTIK MANAGER - SETUP RÁPIDO
# ============================================

echo ""
echo "╔══════════════════════════════════════════╗"
echo "║    MIKROTIK MANAGER - INSTALAÇÃO         ║"
echo "╚══════════════════════════════════════════╝"
echo ""

# Check Node version
NODE_VER=$(node -v 2>/dev/null | cut -d. -f1 | sed 's/v//')
if [ -z "$NODE_VER" ]; then
  echo "❌ Node.js não encontrado. Instale Node.js 18+"
  exit 1
fi
if [ "$NODE_VER" -lt 18 ]; then
  echo "❌ Node.js 18+ é necessário. Versão atual: $(node -v)"
  exit 1
fi
echo "✅ Node.js $(node -v)"

# Install backend
echo ""
echo "📦 Instalando backend..."
cd backend
npm install
if [ $? -ne 0 ]; then
  echo "❌ Erro ao instalar backend"
  exit 1
fi
echo "✅ Backend instalado"

# Install frontend
echo ""
echo "📦 Instalando frontend..."
cd ../frontend
npm install
if [ $? -ne 0 ]; then
  echo "❌ Erro ao instalar frontend"
  exit 1
fi
echo "✅ Frontend instalado"

cd ..

echo ""
echo "╔══════════════════════════════════════════╗"
echo "║  ✅ INSTALAÇÃO CONCLUÍDA!                ║"
echo "╠══════════════════════════════════════════╣"
echo "║                                          ║"
echo "║  1. Configure o IP do VPS:               ║"
echo "║     nano backend/.env                    ║"
echo "║     VPN_SERVER_PUBLIC_IP=SEU_IP          ║"
echo "║                                          ║"
echo "║  2. Inicie o backend:                    ║"
echo "║     cd backend && npm start              ║"
echo "║                                          ║"
echo "║  3. Inicie o frontend (outro terminal):  ║"
echo "║     cd frontend && npm run dev           ║"
echo "║                                          ║"
echo "║  4. Acesse: http://localhost:5173        ║"
echo "║                                          ║"
echo "╚══════════════════════════════════════════╝"
echo ""
