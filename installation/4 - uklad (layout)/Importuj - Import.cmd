@echo off
rem lizard for foobar2000 - import the ready-made Columns UI configuration
rem Author: Hubert Kapuscinski. Copyright (c) 2026 Hubert Kapuscinski. All rights reserved.
setlocal
set "FCL=%~dp0lizard.fcl"
set "FB=%~1"
if not defined FB if exist "%ProgramFiles%\foobar2000\foobar2000.exe" set "FB=%ProgramFiles%\foobar2000\foobar2000.exe"
if not defined FB if exist "%ProgramFiles(x86)%\foobar2000\foobar2000.exe" set "FB=%ProgramFiles(x86)%\foobar2000\foobar2000.exe"
if not defined FB if exist "%LOCALAPPDATA%\Programs\foobar2000\foobar2000.exe" set "FB=%LOCALAPPDATA%\Programs\foobar2000\foobar2000.exe"
if not defined FB (
  echo.
  echo  [PL] Nie znaleziono foobar2000.exe.
  echo       Przeciagnij plik foobar2000.exe na ten plik .cmd albo zaimportuj recznie:
  echo       Ctrl+P ^> Display ^> Columns UI ^> Import configuration... ^> lizard.fcl
  echo.
  echo  [EN] foobar2000.exe was not found.
  echo       Drag foobar2000.exe onto this .cmd file or import manually:
  echo       Ctrl+P ^> Display ^> Columns UI ^> Import configuration... ^> lizard.fcl
  echo.
  pause
  exit /b 1
)
echo.
echo  [PL] Importuje gotowy uklad lizard do Columns UI...
echo       foobar2000 zapyta o potwierdzenie - kliknij Tak, a w oknie wyboru OK.
echo  [EN] Importing the ready-made lizard layout into Columns UI...
echo       foobar2000 asks for confirmation - click Yes, then OK.
echo.
start "" "%FB%" /columnsui:import "%FCL%"
exit /b 0
