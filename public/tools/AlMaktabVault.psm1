Set-StrictMode -Version 2
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security

$script:Format = 'almaktab-vault'
$script:StoreDir = Join-Path $env:LOCALAPPDATA 'AlMaktab'
$script:StoreFile = Join-Path $script:StoreDir 'vault.dpapi'
$script:Entropy = [Text.Encoding]::UTF8.GetBytes('almaktab-vault-v1|dpapi')

function ConvertFrom-B64Url([string]$Text) {
  $s = $Text.Replace('-', '+').Replace('_', '/')
  switch ($s.Length % 4) { 2 { $s += '==' } 3 { $s += '=' } 1 { throw 'Invalid vault file.' } }
  , [Convert]::FromBase64String($s)
}

function Read-VaultFile([string]$Text) {
  try { $f = $Text | ConvertFrom-Json } catch { throw 'This is not a valid vault file.' }
  $names = @($f.PSObject.Properties.Name)
  if ($f.format -ne $script:Format -or $f.v -ne 1 -or $f.cipher -ne 'AES-256-CBC+HMAC-SHA256' -or
      $names -notcontains 'kdf' -or $f.kdf.name -ne 'PBKDF2-SHA256' -or $names -notcontains 'hint') { throw 'This is not a valid vault file, or it is from a newer version.' }
  $iter = [int64]$f.kdf.iter
  if ($iter -lt 100000 -or $iter -gt 10000000) { throw 'The vault file has unsafe settings.' }
  $f
}

function Get-HmacSha256([byte[]]$Key, [byte[]]$Data) {
  $h = New-Object Security.Cryptography.HMACSHA256 -ArgumentList (, $Key)
  try { , $h.ComputeHash($Data) } finally { $h.Dispose() }
}

function Get-VaultKeys([securestring]$Password, [byte[]]$Salt, [int]$Iterations) {
  $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($Password)
  try { $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
  $bytes = [Text.Encoding]::UTF8.GetBytes($plain.Normalize([Text.NormalizationForm]::FormKC))
  $plain = $null
  try {
    try { $kdf = New-Object Security.Cryptography.Rfc2898DeriveBytes -ArgumentList $bytes, $Salt, $Iterations, ([Security.Cryptography.HashAlgorithmName]::SHA256) }
    catch { throw 'This needs Windows 10 (1803 or later) with .NET Framework 4.7.2, or PowerShell 7.' }
    try { $master = $kdf.GetBytes(32) } finally { $kdf.Dispose() }
  } finally { [Array]::Clear($bytes, 0, $bytes.Length) }
  try {
    $prk = Get-HmacSha256 (New-Object byte[] 32) $master
    $enc = Get-HmacSha256 $prk ([byte[]]([Text.Encoding]::UTF8.GetBytes('almaktab-vault-v1|enc') + 1))
    $mac = Get-HmacSha256 $prk ([byte[]]([Text.Encoding]::UTF8.GetBytes('almaktab-vault-v1|mac') + 1))
    @{ Enc = $enc; Mac = $mac }
  } finally { [Array]::Clear($master, 0, $master.Length) }
}

function Test-FixedEqual([byte[]]$A, [byte[]]$B) {
  if ($A.Length -ne $B.Length) { return $false }
  $diff = 0
  for ($i = 0; $i -lt $A.Length; $i++) { $diff = $diff -bor ($A[$i] -bxor $B[$i]) }
  $diff -eq 0
}

function Read-VaultPhrase([string]$Text, [securestring]$Password) {
  $f = Read-VaultFile $Text
  $keys = Get-VaultKeys $Password (ConvertFrom-B64Url $f.kdf.salt) ([int]$f.kdf.iter)
  $bad = 'Wrong password, or the file is damaged.'
  try {
    $signed = ($script:Format, 1, $f.kdf.name, $f.kdf.iter, $f.kdf.salt, $f.hint.rk, $f.hint.created, $f.iv, $f.ct) -join "`n"
    $expected = Get-HmacSha256 $keys.Mac ([Text.Encoding]::UTF8.GetBytes($signed))
    if (-not (Test-FixedEqual $expected (ConvertFrom-B64Url $f.mac))) { throw $bad }
    $aes = [Security.Cryptography.Aes]::Create()
    try {
      $aes.Mode = 'CBC'; $aes.Padding = 'PKCS7'; $aes.Key = $keys.Enc; $aes.IV = (ConvertFrom-B64Url $f.iv)
      $dec = $aes.CreateDecryptor()
      $ct = ConvertFrom-B64Url $f.ct
      $plain = $dec.TransformFinalBlock($ct, 0, $ct.Length)
    } catch { throw $bad } finally { $aes.Dispose() }
    try {
      $len = ($plain[0] -shl 8) -bor $plain[1]
      if ($plain.Length -ne 512 -or $len -lt 1 -or $len -gt 510) { throw $bad }
      $body = [Text.Encoding]::UTF8.GetString($plain, 2, $len) | ConvertFrom-Json
      $body.phrase
    } finally { [Array]::Clear($plain, 0, $plain.Length) }
  } finally { foreach ($k in $keys.Values) { [Array]::Clear($k, 0, $k.Length) } }
}

function Protect-VaultText([string]$Text) {
  $b = [Text.Encoding]::UTF8.GetBytes($Text)
  [Security.Cryptography.ProtectedData]::Protect($b, $script:Entropy, [Security.Cryptography.DataProtectionScope]::CurrentUser)
}

function Unprotect-VaultBytes([byte[]]$Blob) {
  $b = [Security.Cryptography.ProtectedData]::Unprotect($Blob, $script:Entropy, [Security.Cryptography.DataProtectionScope]::CurrentUser)
  [Text.Encoding]::UTF8.GetString($b)
}

function Assert-SafeConsole {
  if ($Host.Name -ne 'ConsoleHost') { throw 'Run this in a regular PowerShell window (not the ISE or an editor terminal).' }
  foreach ($root in 'HKLM:', 'HKCU:') {
    $p = Get-ItemProperty "$root\SOFTWARE\Policies\Microsoft\Windows\PowerShell\Transcription" -ErrorAction SilentlyContinue
    if ($p -and $p.PSObject.Properties['EnableTranscripting'] -and $p.EnableTranscripting -eq 1) {
      throw 'PowerShell transcription is enabled on this PC, so the phrase would be written to a log. Use another PC or the in-app recovery.'
    }
  }
}

function Show-Phrase([string]$Phrase) {
  Assert-SafeConsole
  $words = $Phrase -split ' '
  Write-Host ''
  for ($i = 0; $i -lt $words.Count; $i += 3) {
    $row = ($i..([Math]::Min($i + 2, $words.Count - 1)) | ForEach-Object { '{0,2}. {1,-10}' -f ($_ + 1), $words[$_] }) -join '  '
    Write-Host "  $row"
  }
  Write-Host ''
  Write-Host 'Write it down if you need to, then press Enter. The screen will be cleared.'
  [void][Console]::ReadLine()
  Clear-Host
  try { [Console]::Write("$([char]27)[3J") } catch { }
}

function Show-AlMaktabPhrase {
  [CmdletBinding()]
  param([string]$Path)
  Assert-SafeConsole
  if ($Path) {
    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { throw "File not found: $Path" }
    $text = Get-Content -LiteralPath $Path -Raw -Encoding UTF8
  } else {
    if (-not (Test-Path -LiteralPath $script:StoreFile)) { throw 'No device copy here. Run Import-AlMaktabVault first, or use -Path with your .vault file.' }
    try { $text = Unprotect-VaultBytes ([IO.File]::ReadAllBytes($script:StoreFile)) }
    catch { throw 'This device copy cannot be opened by this Windows profile. Use -Path with your .vault file.' }
  }
  $password = Read-Host -AsSecureString -Prompt 'Backup password'
  $phrase = Read-VaultPhrase $text $password
  Show-Phrase $phrase
  $phrase = $null
}

function Import-AlMaktabVault {
  [CmdletBinding()]
  param([Parameter(Mandatory, Position = 0)][string]$Path, [switch]$Force, [switch]$NoInstall)
  if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { throw "File not found: $Path" }
  if ((Test-Path -LiteralPath $script:StoreFile) -and -not $Force) { throw 'A device copy already exists. Add -Force to replace it.' }
  $text = Get-Content -LiteralPath $Path -Raw -Encoding UTF8
  $null = Read-VaultFile $text
  $password = Read-Host -AsSecureString -Prompt 'Backup password'
  $null = Read-VaultPhrase $text $password
  New-Item -ItemType Directory -Force -Path $script:StoreDir | Out-Null
  [IO.File]::WriteAllBytes($script:StoreFile, (Protect-VaultText $text))
  if (-not $NoInstall -and $PSScriptRoot) {
    $dest = Join-Path (($env:PSModulePath -split ';' | Where-Object { $_ -like "$env:USERPROFILE*" } | Select-Object -First 1)) 'AlMaktabVault'
    if ($dest -and $dest -ne $PSScriptRoot) {
      New-Item -ItemType Directory -Force -Path $dest | Out-Null
      Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'AlMaktabVault.psm1') -Destination $dest -Force
    }
  }
  Write-Host 'Done. From now on, run: Show-AlMaktabPhrase'
  Write-Host 'This copy only works for this Windows profile. Keep your .vault file somewhere else too.'
}

function Remove-AlMaktabVault {
  [CmdletBinding(SupportsShouldProcess)]
  param()
  if (Test-Path -LiteralPath $script:StoreFile) {
    if ($PSCmdlet.ShouldProcess($script:StoreFile, 'Delete the device copy')) { Remove-Item -LiteralPath $script:StoreFile -Force }
  } else { Write-Host 'No device copy found.' }
}

Export-ModuleMember -Function Show-AlMaktabPhrase, Import-AlMaktabVault, Remove-AlMaktabVault
