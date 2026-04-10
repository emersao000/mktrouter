@echo off
setlocal

pushd "%~dp0"

where node >nul 2>&1
if errorlevel 1 (
  echo Node.js nao encontrado no PATH.
  echo Instale Node.js 18+ e tente novamente.
  pause
  exit /b 1
)

where npm >nul 2>&1
if errorlevel 1 (
  echo npm nao encontrado no PATH.
  echo Instale Node.js 18+ e tente novamente.
  pause
  exit /b 1
)

if not exist "backend\node_modules" (
  echo Instalando dependencias do backend...
  pushd "backend"
  call npm install
  popd
  if errorlevel 1 (
    echo Falha ao instalar dependencias do backend.
    pause
    exit /b 1
  )
)

if not exist "frontend\node_modules" (
  echo Instalando dependencias do frontend...
  pushd "frontend"
  call npm install
  popd
  if errorlevel 1 (
    echo Falha ao instalar dependencias do frontend.
    pause
    exit /b 1
  )
)

echo Iniciando backend...
start "MTK Backend" cmd /k "cd /d \"%~dp0backend\" && npm run dev"

echo Iniciando frontend...
start "MTK Frontend" cmd /k "cd /d \"%~dp0frontend\" && npm run dev"

echo Aplicacao iniciada em janelas separadas.
popd
exit /b 0
