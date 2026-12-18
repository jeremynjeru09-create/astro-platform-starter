@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is not installed. Install the LTS version from https://nodejs.org then double-click this file again. & pause & exit /b 1)
if not exist node_modules (
  echo Installing, please wait...
  call npm install || (echo Install failed. Check your internet and try again. & pause & exit /b 1)
)
if not exist data mkdir data
if not exist data\admin.set (
  set /p ADMIN_EMAIL=Choose your admin email: 
  set /p ADMIN_PASSWORD=Choose your admin password, 10 or more characters: 
  echo done> data\admin.set
)
start "" http://localhost:3000
echo Shop is starting. Keep this window open. Staff login: http://localhost:3000/admin-login.html
call npm start
pause
