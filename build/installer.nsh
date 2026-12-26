; MoveSee Rar —— 安装时写入资源管理器右键菜单（仅当前用户 HKCU，卸载时删除）
; 由 electron-builder 的 nsis.include 引入：customInstall / customUnInstall 是两个约定宏名

!macro DBZ_EXTRACT_VERBS EXT
  ; 解压到当前文件夹
  WriteRegStr HKCU "Software\Classes\SystemFileAssociations\${EXT}\shell\MoveSeeRarExtractHere" "" "解压到当前文件夹(&X)"
  WriteRegStr HKCU "Software\Classes\SystemFileAssociations\${EXT}\shell\MoveSeeRarExtractHere" "Icon" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr HKCU "Software\Classes\SystemFileAssociations\${EXT}\shell\MoveSeeRarExtractHere" "MultiSelectModel" "Single"
  WriteRegStr HKCU "Software\Classes\SystemFileAssociations\${EXT}\shell\MoveSeeRarExtractHere\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --shell-extract-here "%1"'

  ; 解压到同名文件夹
  WriteRegStr HKCU "Software\Classes\SystemFileAssociations\${EXT}\shell\MoveSeeRarExtractTo" "" "解压到同名文件夹(&E)"
  WriteRegStr HKCU "Software\Classes\SystemFileAssociations\${EXT}\shell\MoveSeeRarExtractTo" "Icon" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr HKCU "Software\Classes\SystemFileAssociations\${EXT}\shell\MoveSeeRarExtractTo" "MultiSelectModel" "Single"
  WriteRegStr HKCU "Software\Classes\SystemFileAssociations\${EXT}\shell\MoveSeeRarExtractTo\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --shell-extract-to "%1"'
!macroend

!macro DBZ_DEL_EXTRACT_VERBS EXT
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\${EXT}\shell\MoveSeeRarExtractHere"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\${EXT}\shell\MoveSeeRarExtractTo"
!macroend

!macro customInstall
  ; 文件：添加到“MoveSee Rar”（MultiSelectModel=Player：多选时资源管理器各调一次，程序内部合并成一个对话框）
  WriteRegStr HKCU "Software\Classes\*\shell\MoveSeeRarAdd" "" "添加到“MoveSee Rar”(&A)"
  WriteRegStr HKCU "Software\Classes\*\shell\MoveSeeRarAdd" "Icon" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr HKCU "Software\Classes\*\shell\MoveSeeRarAdd" "MultiSelectModel" "Player"
  WriteRegStr HKCU "Software\Classes\*\shell\MoveSeeRarAdd\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --shell-add "%1"'

  ; 文件夹：添加到“MoveSee Rar”
  WriteRegStr HKCU "Software\Classes\Directory\shell\MoveSeeRarAdd" "" "添加到“MoveSee Rar”(&A)"
  WriteRegStr HKCU "Software\Classes\Directory\shell\MoveSeeRarAdd" "Icon" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr HKCU "Software\Classes\Directory\shell\MoveSeeRarAdd" "MultiSelectModel" "Player"
  WriteRegStr HKCU "Software\Classes\Directory\shell\MoveSeeRarAdd\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --shell-add "%1"'

  ; 各类压缩包的右键解压
  !insertmacro DBZ_EXTRACT_VERBS ".7z"
  !insertmacro DBZ_EXTRACT_VERBS ".zip"
  !insertmacro DBZ_EXTRACT_VERBS ".rar"
  !insertmacro DBZ_EXTRACT_VERBS ".tar"
  !insertmacro DBZ_EXTRACT_VERBS ".gz"
  !insertmacro DBZ_EXTRACT_VERBS ".tgz"
  !insertmacro DBZ_EXTRACT_VERBS ".bz2"
  !insertmacro DBZ_EXTRACT_VERBS ".xz"
  !insertmacro DBZ_EXTRACT_VERBS ".cab"
  !insertmacro DBZ_EXTRACT_VERBS ".iso"
  !insertmacro DBZ_EXTRACT_VERBS ".001"
!macroend

!macro customUnInstall
  DeleteRegKey HKCU "Software\Classes\*\shell\MoveSeeRarAdd"
  DeleteRegKey HKCU "Software\Classes\Directory\shell\MoveSeeRarAdd"
  !insertmacro DBZ_DEL_EXTRACT_VERBS ".7z"
  !insertmacro DBZ_DEL_EXTRACT_VERBS ".zip"
  !insertmacro DBZ_DEL_EXTRACT_VERBS ".rar"
  !insertmacro DBZ_DEL_EXTRACT_VERBS ".tar"
  !insertmacro DBZ_DEL_EXTRACT_VERBS ".gz"
  !insertmacro DBZ_DEL_EXTRACT_VERBS ".tgz"
  !insertmacro DBZ_DEL_EXTRACT_VERBS ".bz2"
  !insertmacro DBZ_DEL_EXTRACT_VERBS ".xz"
  !insertmacro DBZ_DEL_EXTRACT_VERBS ".cab"
  !insertmacro DBZ_DEL_EXTRACT_VERBS ".iso"
  !insertmacro DBZ_DEL_EXTRACT_VERBS ".001"
!macroend
