@echo off
cd /d C:\MTO
echo Starting Fleet Management App...
start http://localhost:5000
node server.js
pause
