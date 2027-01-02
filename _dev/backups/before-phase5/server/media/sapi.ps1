# Windows' built-in offline text-to-speech (free). Called by server/media/voice.ts.
#   list:   sapi.ps1 -List
#   speak:  sapi.ps1 -TextFile in.txt -OutFile out.wav -Voice "Microsoft Zira Desktop" -Rate 0
# Text is read from a file, never from the command line.
param(
  [switch]$List,
  [string]$TextFile,
  [string]$OutFile,
  [string]$Voice,
  [int]$Rate = 0
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
  if ($List) {
    $s.GetInstalledVoices() | Where-Object { $_.Enabled } | ForEach-Object {
      "{0}|{1}" -f $_.VoiceInfo.Name, $_.VoiceInfo.Culture.Name
    }
    exit 0
  }
  if ($Voice) { $s.SelectVoice($Voice) }
  $s.Rate = [Math]::Max(-10, [Math]::Min(10, $Rate))
  $s.SetOutputToWaveFile($OutFile)
  $s.Speak([IO.File]::ReadAllText($TextFile, [Text.Encoding]::UTF8))
} finally {
  $s.Dispose()
}
