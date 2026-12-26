param(
  [string]$KeystoreFile = "saskatv-release.jks"
)

$ErrorActionPreference = "Stop"
$Alias = "AED"
$DName = "CN=AED STUDIO CREATIVE, OU=MALANGBONG, O=GARUT, C=ID"

if (Test-Path $KeystoreFile) {
  Write-Error "File keystore '$KeystoreFile' sudah ada. Hapus atau pilih nama lain agar kunci permanen tidak tertimpa."
  exit 1
}

$SecurePass = Read-Host "Masukkan password keystore (min. 6 karakter)" -AsSecureString
$SecureConfirm = Read-Host "Ulangi password keystore" -AsSecureString

$Bstr1 = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($SecurePass)
$Bstr2 = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($SecureConfirm)
$Pass = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($Bstr1)
$Confirm = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($Bstr2)
[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($Bstr1)
[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($Bstr2)

if ($Pass -ne $Confirm -or $Pass.Length -lt 6) {
  Write-Error "Password tidak cocok atau kurang dari 6 karakter."
  exit 1
}

keytool -genkeypair -v `
  -keystore $KeystoreFile `
  -alias $Alias `
  -keyalg RSA `
  -keysize 2048 `
  -validity 10000 `
  -storepass $Pass `
  -keypass $Pass `
  -dname $DName

$Bytes = [IO.File]::ReadAllBytes((Resolve-Path $KeystoreFile))
$Base64 = [Convert]::ToBase64String($Bytes)
$Base64 | Out-File -FilePath "$KeystoreFile.base64.txt" -Encoding ascii -NoNewline

Write-Host ""
Write-Host "Keystore permanen berhasil dibuat: $KeystoreFile" -ForegroundColor Green
Write-Host "Base64 disimpan di             : $KeystoreFile.base64.txt" -ForegroundColor Green
Write-Host "Alias                          : $Alias (menghasilkan META-INF/AED.SF & META-INF/AED.RSA)"
Write-Host "Sertifikat                     : $DName"
Write-Host ""
Write-Host "Tambahkan ke GitHub Repository -> Settings -> Secrets and variables -> Actions:"
Write-Host "  1. ANDROID_KEYSTORE_BASE64   = (isi file $KeystoreFile.base64.txt)"
Write-Host "  2. ANDROID_KEYSTORE_PASSWORD = (password yang baru Anda buat)"
Write-Host "  3. ANDROID_KEY_PASSWORD      = (password yang baru Anda buat)"
Write-Host ""
Write-Host "PENTING: Simpan file keystore di tempat aman dan JANGAN commit ke GitHub." -ForegroundColor Yellow
