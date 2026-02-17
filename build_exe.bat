@echo off
setlocal

echo [1/2] Building desktop client (okmess.exe)...
pyinstaller --clean okmess-client.spec

echo [2/2] Done.
echo Executable: dist\okmess.exe
pause
