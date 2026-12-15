' Starts the WhatsApp sender with no window, so it cannot be paused or closed by a click by mistake.
' Used by the Windows startup shortcut. What it does is written to online-data\sender.log.
' Set it up once first with start-sender.bat (it asks for the app address and the sender key).
Set fso = CreateObject("Scripting.FileSystemObject")
here = fso.GetParentFolderName(WScript.ScriptFullName)
Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = here
sh.Run "cmd /c """ & here & "\start-sender.bat"" < nul", 0, False
