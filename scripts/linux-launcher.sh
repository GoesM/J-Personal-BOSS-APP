#!/bin/sh
# Install or refresh only this user's app-menu entry. No root access needed.
set -eu
root=$(CDPATH= cd -P -- "$(dirname -- "$0")" && pwd)
app="$root/j-personal-boss-app"
icon="$root/resources/app/src/team-icons/INTJ.png"
test -x "$app" && test -f "$icon" || { echo "请先完整解压J人-团队APP。" >&2; exit 1; }
# Reject desktop-entry substitutions and multiline commands. Spaces and
# non-ASCII names work without invoking an intermediate shell on launch.
case "$root" in
  *'"'*|*'%'*|*'$'*|*'`'*|*'\'*|*'
'*) echo "请将应用移到路径中不含特殊字符的目录，再注册快捷方式。" >&2; exit 1 ;;
esac
destination="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
mkdir -p "$destination"
entry="$destination/j-personal-boss-app.desktop"
if [ -e "$entry" ] && ! grep -qx 'X-J-Personal-Boss=true' "$entry"; then
  echo "已有同名的其他快捷方式，未覆盖。" >&2
  exit 1
fi
temp=$(mktemp "$destination/.boss-XXXXXX")
trap 'rm -f -- "$temp"' EXIT
cat > "$temp" <<EOF
[Desktop Entry]
Type=Application
Name=J人-团队APP
Comment=团队档案、成员、技能与项目管理
Exec="$app"
Icon=$icon
Terminal=false
Categories=Office;ProjectManagement;
X-J-Personal-Boss=true
EOF
chmod 644 "$temp"
mv -fT -- "$temp" "$entry"
echo "已更新应用菜单中的 J人-团队APP。"
