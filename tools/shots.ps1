# The extension drawn from sample data (tools/mock.js stubs chrome.* and fetch; every outlet and headline in it is made up),
# by headless Edge, from a copy of the panel in %TEMP%:
#   powershell -ExecutionPolicy Bypass -File tools/shots.ps1 [-Out <folder>]
#     the store's five 1280x800 screenshots, by default in ..\_publish\JetSEO-News-<version>\ (the release kit)
#   powershell -ExecutionPolicy Bypass -File tools/shots.ps1 -Check
#     the smoke check: every list and «تنظیمات» is drawn and nothing in the panel throws or logs an error; exits 1 if one does
param([string]$Out, [switch]$Check)
# an Edge that is missing or refuses to start stops the script, rather than a check or a shot reported done without it
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$version = (Get-Content "$root\manifest.json" -Raw | ConvertFrom-Json).version
$edge = "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
$work = Join-Path $env:TEMP "jetseo-news-shots"
New-Item -ItemType Directory -Force $work | Out-Null
Copy-Item "$root\api.js", "$root\lib.js", "$root\panel.js", "$root\panel.css" $work -Force
Copy-Item "$root\icons", "$root\fonts", "$root\mascot" $work -Recurse -Force
$utf8 = New-Object Text.UTF8Encoding($false)
[IO.File]::WriteAllText("$work\mock.js", [IO.File]::ReadAllText("$PSScriptRoot\mock.js").Replace("__VERSION__", $version), $utf8)
$html = [IO.File]::ReadAllText("$root\panel.html").Replace('<script src="api.js">', '<script src="mock.js"></script><script src="api.js">')
[IO.File]::WriteAllText("$work\panel.html", $html, $utf8)
$base = "file:///" + ($work -replace "\\", "/" -replace " ", "%20") + "/panel.html?view=tab&shot="
# --allow-file-access-from-files: the panel's own file:// scripts count as same-origin, so an error is reported with its
# text instead of Chrome's masked «Script error.»
$edgeArgs = @("--headless=new", "--disable-gpu", "--hide-scrollbars", "--user-data-dir=`"$work\profile`"", "--window-size=1280,800", "--virtual-time-budget=6000", "--allow-file-access-from-files")

if ($Check) {
    $failed = 0
    foreach ($shot in "dash", "topics", "gap", "telegram", "media", "global", "trends", "social", "keywords", "wiki", "days", "mine", "writes", "settings") {
        # --dump-dom prints the page as drawn once the virtual time is spent (Edge's stdout reaches only a redirected file).
        # The last list's file goes first: an Edge that wrote nothing must not pass on the page before it.
        Remove-Item "$work\dom.html" -ErrorAction SilentlyContinue
        Start-Process $edge -Wait -WindowStyle Hidden -RedirectStandardOutput "$work\dom.html" -ArgumentList ($edgeArgs + "--dump-dom", "`"$base$shot`"")
        $dom = [IO.File]::ReadAllText("$work\dom.html", $utf8)
        $errors = if ($dom -match 'data-errors="([^"]*)"') { [Net.WebUtility]::HtmlDecode($Matches[1]) }
        # drawn: <main> holds more than its own end tag, and no skeleton is left waiting for an answer
        $why = if ($dom -notmatch '<main id="main"[^>]*>\s*(?!</main>)\S') { "nothing drawn" } elseif ($dom -match 'class="(skel|loading)"') { "still loading" }
        if ($errors -or $why) { $failed++; "FAIL $shot$(if ($why) { ": $why" }) $errors" } else { "ok   $shot" }
    }
    exit [int]($failed -gt 0)
}

if (-not $Out) { $Out = Join-Path (Split-Path -Parent $root) "_publish\JetSEO-News-$version" }
New-Item -ItemType Directory -Force $Out | Out-Null
$shots = [ordered]@{
    "screenshot-1-dash" = "dash"
    # the lower half of the dashboard: mock.js moves the list up to the card whose heading holds this text
    "screenshot-2-team" = "dash&to=%D8%AA%DB%8C%D9%85%20%D8%A7%D9%84%D8%A7%D9%86%20%DA%86%D9%87"
    "screenshot-3-topics" = "topics"
    "screenshot-4-social" = "social"
    "screenshot-5-keywords" = "keywords"
}
foreach ($name in $shots.Keys) {
    Remove-Item "$Out\$name.png" -ErrorAction SilentlyContinue
    Start-Process $edge -Wait -WindowStyle Hidden -ArgumentList ($edgeArgs + "--screenshot=`"$Out\$name.png`"", "`"$base$($shots[$name])`"")
    if (-not (Test-Path "$Out\$name.png")) { throw "Edge drew no $name.png" }
    "$Out\$name.png"
}
