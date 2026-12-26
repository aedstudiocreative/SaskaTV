#!/usr/bin/env bash
set -euo pipefail

KEYSTORE_FILE="${1:-saskatv-release.jks}"
ALIAS="AED"
DNAME="CN=AED STUDIO CREATIVE, OU=MALANGBONG, O=GARUT, C=ID"

if [ -f "$KEYSTORE_FILE" ]; then
  echo "File keystore '$KEYSTORE_FILE' sudah ada. Hapus atau pilih nama file lain agar tidak menimpa kunci permanen Anda."
  exit 1
fi

read -rsp "Masukkan password keystore (min. 6 karakter): " STORE_PASS
echo ""
read -rsp "Ulangi password keystore: " STORE_PASS_CONFIRM
echo ""

if [ "$STORE_PASS" != "$STORE_PASS_CONFIRM" ] || [ "${#STORE_PASS}" -lt 6 ]; then
  echo "Password tidak cocok atau kurang dari 6 karakter."
  exit 1
fi

keytool -genkeypair -v \
  -keystore "$KEYSTORE_FILE" \
  -alias "$ALIAS" \
  -keyalg RSA \
  -keysize 2048 \
  -validity 10000 \
  -storepass "$STORE_PASS" \
  -keypass "$STORE_PASS" \
  -dname "$DNAME"

echo ""
echo "Keystore permanen berhasil dibuat: $KEYSTORE_FILE"
echo "Alias     : $ALIAS (menghasilkan META-INF/AED.SF & META-INF/AED.RSA)"
echo "Sertifikat: $DNAME"
echo ""
echo "Simpan nilai berikut ke GitHub Repository -> Settings -> Secrets and variables -> Actions:"
echo "  1. ANDROID_KEYSTORE_PASSWORD = (password yang baru Anda buat)"
echo "  2. ANDROID_KEY_PASSWORD      = (password yang baru Anda buat)"
echo "  3. ANDROID_KEYSTORE_BASE64   = (output di bawah ini)"
echo ""
base64 -w 0 "$KEYSTORE_FILE" 2>/dev/null || base64 "$KEYSTORE_FILE" | tr -d '\n'
echo ""
echo ""
echo "PENTING: Simpan file '$KEYSTORE_FILE' di tempat aman (JANGAN commit ke GitHub)."
