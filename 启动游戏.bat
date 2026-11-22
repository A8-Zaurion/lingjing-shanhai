@echo off
cd /d "%~dp0"
title 灵境山海-体感漫游
echo.
echo   灵境 · 山海 —— 全身体感漫游
echo   正在启动本地服务，浏览器马上自动打开…
echo   玩完后关闭那个最小化的黑色窗口即可退出服务
echo.
start "灵境山海-本地服务" /min node server.mjs
ping -n 3 127.0.0.1 >nul
start "" http://localhost:5173
exit