; Register optional per-user handlers without changing the active default.
!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr HKCU "Software\Classes\UniversalMarkdownReader.Document" "" "Markdown Document"
  WriteRegStr HKCU "Software\Classes\UniversalMarkdownReader.Document\DefaultIcon" "" '$"$INSTDIR\${MAINBINARYNAME}.exe$",0'
  WriteRegStr HKCU "Software\Classes\UniversalMarkdownReader.Document\shell\open\command" "" '$"$INSTDIR\${MAINBINARYNAME}.exe$" -- $"%1$"'
  WriteRegNone HKCU "Software\Classes\.md\OpenWithProgids" "UniversalMarkdownReader.Document"
  WriteRegNone HKCU "Software\Classes\.markdown\OpenWithProgids" "UniversalMarkdownReader.Document"
  WriteRegNone HKCU "Software\Classes\.json\OpenWithProgids" "UniversalMarkdownReader.Document"
  WriteRegNone HKCU "Software\Classes\.yaml\OpenWithProgids" "UniversalMarkdownReader.Document"
  WriteRegNone HKCU "Software\Classes\.yml\OpenWithProgids" "UniversalMarkdownReader.Document"
  WriteRegStr HKCU "Software\UniversalMarkdownReader\Capabilities" "ApplicationName" "Rama Reader"
  WriteRegStr HKCU "Software\UniversalMarkdownReader\Capabilities" "ApplicationDescription" "Read a local Markdown, JSON or YAML document"
  WriteRegStr HKCU "Software\UniversalMarkdownReader\Capabilities\FileAssociations" ".md" "UniversalMarkdownReader.Document"
  WriteRegStr HKCU "Software\UniversalMarkdownReader\Capabilities\FileAssociations" ".markdown" "UniversalMarkdownReader.Document"
  WriteRegStr HKCU "Software\UniversalMarkdownReader\Capabilities\FileAssociations" ".json" "UniversalMarkdownReader.Document"
  WriteRegStr HKCU "Software\UniversalMarkdownReader\Capabilities\FileAssociations" ".yaml" "UniversalMarkdownReader.Document"
  WriteRegStr HKCU "Software\UniversalMarkdownReader\Capabilities\FileAssociations" ".yml" "UniversalMarkdownReader.Document"
  WriteRegStr HKCU "Software\RegisteredApplications" "Rama Reader" "Software\UniversalMarkdownReader\Capabilities"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  DeleteRegValue HKCU "Software\Classes\.md\OpenWithProgids" "UniversalMarkdownReader.Document"
  DeleteRegValue HKCU "Software\Classes\.markdown\OpenWithProgids" "UniversalMarkdownReader.Document"
  DeleteRegValue HKCU "Software\Classes\.json\OpenWithProgids" "UniversalMarkdownReader.Document"
  DeleteRegValue HKCU "Software\Classes\.yaml\OpenWithProgids" "UniversalMarkdownReader.Document"
  DeleteRegValue HKCU "Software\Classes\.yml\OpenWithProgids" "UniversalMarkdownReader.Document"
  DeleteRegValue HKCU "Software\RegisteredApplications" "Rama Reader"
  DeleteRegKey HKCU "Software\UniversalMarkdownReader\Capabilities"
  DeleteRegKey /ifempty HKCU "Software\UniversalMarkdownReader"
  DeleteRegKey HKCU "Software\Classes\UniversalMarkdownReader.Document"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
