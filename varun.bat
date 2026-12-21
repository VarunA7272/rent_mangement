@echo off
setlocal

:: Folder name (rent-manager) and its parent directory
for %%I in ("%~dp0.") do set "NAME=%%~nxI"
set "PARENT=%~dp0.."
set "OUT=%PARENT%\%NAME%.zip"

if exist "%OUT%" del "%OUT%"

echo Zipping %NAME% (excluding node_modules)...
tar -a -c -f "%OUT%" -C "%PARENT%" --exclude="node_modules" "%NAME%"

if %errorlevel%==0 (
    echo Done: %OUT%
) else (
    echo Something went wrong.
)
pause