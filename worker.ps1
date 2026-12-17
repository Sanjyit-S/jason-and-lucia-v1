param([switch]$Voice, [switch]$Check, [int]$FixturePid)
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
function Send-Result($object) {
    [Console]::WriteLine(($object | ConvertTo-Json -Depth 6 -Compress))
}
function Wait-WinRT($operation, $type) {
    $task = $script:asTask.MakeGenericMethod($type).Invoke($null,@($operation))
    $task.GetAwaiter().GetResult()
}
function Read-Image($bitmap) {
    $timer = [Diagnostics.Stopwatch]::StartNew()
    $stream = New-Object IO.MemoryStream
    try {
        $bitmap.Save($stream,[Drawing.Imaging.ImageFormat]::Bmp)
        $stream.Position=0
        $random = [System.IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($stream)
        $decoder = Wait-WinRT ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($random)) ([Windows.Graphics.Imaging.BitmapDecoder])
        $software = Wait-WinRT ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
        $result = Wait-WinRT ($script:engine.RecognizeAsync($software)) ([Windows.Media.Ocr.OcrResult])
        $lines = foreach($line in @($result.Lines)) {
            $first = @($line.Words)[0].BoundingRect
            [ordered]@{text=$line.Text; x=[int]$first.X; y=[int]$first.Y; height=[int]$first.Height}
        }
        return @{lines=@($lines); ms=$timer.ElapsedMilliseconds}
    } finally {
        if($software){ $software.Dispose() }
        $stream.Dispose()
        $bitmap.Dispose()
    }
}
function Get-Target($request) {
    $handle = [Desktop]::GetForegroundWindow()
    if ($FixturePid) { $handle=[IntPtr]([long]$request.handle) }
    if (!$handle -or ($request.handle -and $request.handle -ne $handle.ToInt64())) { throw 'Switch back to the source window.' }
    $processId=0
    [void][Desktop]::GetWindowThreadProcessId($handle,[ref]$processId)
    $process=Get-Process -Id $processId
    $name=$process.ProcessName
    $title=[Windows.Automation.AutomationElement]::FromHandle($handle).Current.Name
    if ($FixturePid -and ($processId -ne $FixturePid -or $title -ne "Lucia synthetic editor")) { throw "Wrong test fixture." }
    $deny='(?i)1password|bitwarden|keepass|lastpass|dashlane|proton.?pass|nordpass|passwords?|incognito|inprivate|private (browsing|window|tab)|bank|paypal|venmo|paytm|phonepe|chase\.com|hdfc|icici|sbi\.|credit card|wallet|\.env\b'
    $identity="$name $title"
    if ($identity -match $deny) { throw 'Private window. Capture blocked.' }
    if ($name -match '^(chrome|msedge|firefox|brave|opera|vivaldi|arc)$') {
        $identity += ' ' + [Desktop]::BrowserInfo($handle)
        if ($identity -match $deny) { throw 'Private browser page. Capture blocked.' }
    }
    foreach ($word in $request.block) {
        if ($word -and $identity.IndexOf($word,[StringComparison]::OrdinalIgnoreCase) -ge 0) { throw 'Blocked by your privacy list.' }
    }
    $hash=[Security.Cryptography.SHA256]::Create()
    $stamp=[Convert]::ToBase64String($hash.ComputeHash([Text.Encoding]::UTF8.GetBytes($identity)))
    if ($request.stamp -and $request.stamp -ne $stamp) { throw 'Page changed. Capture again.' }
    $rect=[Desktop]::Rect($handle)
    return @{handle=$handle.ToInt64(); stamp=$stamp; app=$name; x=$rect.X; y=$rect.Y; width=$rect.Width; height=$rect.Height}
}
function Invoke-Request($request) {
    switch ($request.op) {
        'speak' {
            $speaker.SpeakAsyncCancelAll()
            [void]$speaker.SpeakAsync($request.text)
            return 'Speaking'
        }
        'stop' { $speaker.SpeakAsyncCancelAll(); return 'Stopped' }
        'listen' {
            $speaker.SpeakAsyncCancelAll()
            $listener=New-Object System.Speech.Recognition.SpeechRecognitionEngine
            try {
                $choices=New-Object System.Speech.Recognition.Choices
                $choices.Add([string[]]@('translate to Telugu','make it shorter','summarize','draft a reply','find the error','extract tasks','explain this','copy text','cancel','read aloud'))
                $grammar=New-Object System.Speech.Recognition.GrammarBuilder
                $grammar.Append($choices)
                $listener.LoadGrammar((New-Object System.Speech.Recognition.Grammar($grammar)))
                $listener.SetInputToDefaultAudioDevice()
                $heard=$listener.Recognize([TimeSpan]::FromSeconds(6))
                if (!$heard -or $heard.Confidence -lt 0.50) { throw 'No clear command. Try again.' }
                return $heard.Text
            } finally { $listener.Dispose() }
        }
        'probe' {
            $sample=New-Object Drawing.Bitmap(500,120)
            $graphics=[Drawing.Graphics]::FromImage($sample)
            $graphics.Clear([Drawing.Color]::White)
            $graphics.DrawString('Hello Lucia', (New-Object Drawing.Font('Arial',32)),[Drawing.Brushes]::Black,15,10)
            $graphics.Dispose()
            return Read-Image $sample
        }
    }
    $foreground=[Desktop]::GetForegroundWindow()
    $target=Get-Target $request
    $hwnd=[IntPtr]$target.handle
    if ($request.op -eq 'target') { return $target }
    if ($request.op -in 'inspect','fill') {
        $profile=New-Object 'System.Collections.Generic.Dictionary[string,string]'
        foreach($field in $request.profile.PSObject.Properties) {
            if ($field.Value) { $profile.Add($field.Name,$field.Value) }
        }
        return @{fields=@([Desktop]::Fill($hwnd,$profile,($request.op -eq 'fill')))}
    }
    if ($request.op -ne 'capture') { throw 'Unknown operation.' }
    $area=New-Object Drawing.Rectangle(0,0,$target.width,$target.height)
    if($request.area) {
        $a=$request.area
        $area=New-Object Drawing.Rectangle($a.x,$a.y,$a.width,$a.height)
    }
    $image=[Desktop]::Capture($hwnd,$area)
    try {
        $again=Get-Target $request
        if ($again.handle -ne $target.handle -or $again.stamp -ne $target.stamp) { throw 'Source changed during capture.' }
        $target.ocr=Read-Image $image
        if ($FixturePid) { $target.before=$foreground.ToInt64(); $target.after=[Desktop]::GetForegroundWindow().ToInt64() }
        return $target
    } finally { $image.Dispose() }
}
if ($Voice) {
    Add-Type -AssemblyName System.Speech
    $speaker=New-Object System.Speech.Synthesis.SpeechSynthesizer
    $speaker.SelectVoiceByHints([System.Speech.Synthesis.VoiceGender]::Female)
    $speaker.Rate=1
} else {
    Add-Type -AssemblyName System.Runtime.WindowsRuntime,System.Drawing,WindowsBase,UIAutomationClient,UIAutomationTypes
    $refs=@('System.Drawing','System.Core',[Windows.Automation.AutomationElement].Assembly.Location,[Windows.Automation.AutomationElementIdentifiers].Assembly.Location,[Windows.Rect].Assembly.Location)
    Add-Type -Path "$PSScriptRoot\Desktop.cs" -ReferencedAssemblies $refs
    [void][Desktop]::SetProcessDpiAwarenessContext([IntPtr](-4))
    $null=[Windows.Graphics.Imaging.BitmapDecoder,Windows.Foundation,ContentType=WindowsRuntime]
    $null=[Windows.Media.Ocr.OcrResult,Windows.Foundation,ContentType=WindowsRuntime]
    $engine=[Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]::TryCreateFromUserProfileLanguages()
    if (!$engine) { throw 'Install a Windows OCR language pack.' }
    $script:asTask=[System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
        $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation' + [char]96 + '1'
    } | Select-Object -First 1
    if ($Check) { Send-Result (Invoke-Request @{op='probe'}); exit }
    [Desktop]::Watch()
}
Send-Result @{event='ready'}
while ($null -ne ($line=[Console]::ReadLine())) {
    try {
        $request=$line | ConvertFrom-Json
        $data=Invoke-Request $request
        Send-Result @{id=$request.id;data=$data}
    } catch { Send-Result @{id=$request.id;error=$_.Exception.Message} }
}
