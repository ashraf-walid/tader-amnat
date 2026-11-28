$ErrorActionPreference = "Stop"

$scriptPath = $MyInvocation.MyCommand.Path
$scriptDirectory = Split-Path -Parent $scriptPath
$configPath = Join-Path $scriptDirectory "navis-relay.config.ps1"

if (!(Test-Path $configPath)) {
  Write-Host "Missing local settings file: $configPath"
  Write-Host "Copy navis-relay.config.example.ps1 to navis-relay.config.ps1 and fill it in."
  exit 1
}

. $configPath

$requiredSettings = @("N4_BILLING_URL", "N4_BILLING_USER", "N4_BILLING_PASS", "ALLOWED_ORIGIN")
foreach ($settingName in $requiredSettings) {
  if ([String]::IsNullOrEmpty([String]$NavisRelayConfig[$settingName])) {
    Write-Host "Missing setting: $settingName"
    exit 1
  }
}

$port = 8787
if ($NavisRelayConfig.ContainsKey("PORT") -and $NavisRelayConfig["PORT"]) {
  $port = [int]$NavisRelayConfig["PORT"]
}
if ($port -lt 1024 -or $port -gt 65535) {
  Write-Host "PORT must be between 1024 and 65535."
  exit 1
}

function Send-RelayResponse {
  param(
    $Stream,
    [int]$StatusCode,
    [string]$StatusText,
    [string]$ContentType,
    [string]$Body,
    [string]$Origin,
    [bool]$Preflight = $false
  )

  $bodyBytes = [System.Text.Encoding]::UTF8.GetBytes([String]$Body)
  $responseHeaders = "HTTP/1.1 $StatusCode $StatusText`r`n"
  $responseHeaders += "Content-Type: $ContentType`r`n"
  $responseHeaders += "Content-Length: $($bodyBytes.Length)`r`n"
  $responseHeaders += "Cache-Control: no-store`r`n"
  $responseHeaders += "X-Content-Type-Options: nosniff`r`n"
  $responseHeaders += "Connection: close`r`n"

  if (![String]::IsNullOrEmpty($Origin)) {
    $responseHeaders += "Access-Control-Allow-Origin: $Origin`r`n"
    $responseHeaders += "Vary: Origin`r`n"
    if ($Preflight) {
      $responseHeaders += "Access-Control-Allow-Methods: GET, OPTIONS`r`n"
      $responseHeaders += "Access-Control-Allow-Headers: Content-Type`r`n"
    }
  }

  $responseHeaders += "`r`n"
  $headerBytes = [System.Text.Encoding]::ASCII.GetBytes($responseHeaders)
  $Stream.Write($headerBytes, 0, $headerBytes.Length)
  if ($bodyBytes.Length -gt 0) {
    $Stream.Write($bodyBytes, 0, $bodyBytes.Length)
  }
  $Stream.Flush()
}

function Get-NavisXml {
  $url = [String]$NavisRelayConfig["N4_BILLING_URL"]
  $params = [String]$NavisRelayConfig["N4_BILLING_PARAMS"]
  $params = $params -replace "^[?&]+", ""
  if (![String]::IsNullOrEmpty($params)) {
    $separator = "?"
    if ($url.Contains("?")) { $separator = "&" }
    $url = $url + $separator + $params
  }

  $uri = New-Object System.Uri($url)
  if ($uri.Scheme -ne "http" -and $uri.Scheme -ne "https") {
    throw "N4_BILLING_URL must use HTTP or HTTPS."
  }

  $request = [System.Net.HttpWebRequest]::Create($uri)
  $request.Method = "GET"
  $request.Accept = "text/xml, application/xml"
  $request.Timeout = 120000
  $request.ReadWriteTimeout = 120000
  $request.KeepAlive = $false
  $request.Proxy = $null

  $credentialText = [String]$NavisRelayConfig["N4_BILLING_USER"] + ":" + [String]$NavisRelayConfig["N4_BILLING_PASS"]
  $credentialBytes = [System.Text.Encoding]::UTF8.GetBytes($credentialText)
  $basicAuth = [Convert]::ToBase64String($credentialBytes)
  $request.Headers.Add("Authorization", "Basic $basicAuth")

  $response = $null
  $reader = $null
  try {
    $response = $request.GetResponse()
    $reader = New-Object System.IO.StreamReader($response.GetResponseStream())
    $xml = $reader.ReadToEnd()
  } catch {
    if ($_.Exception -is [System.Net.WebException] -and $_.Exception.Response -ne $null) {
      $statusCode = [int]$_.Exception.Response.StatusCode
      throw "Navis returned HTTP $statusCode."
    }
    throw "Could not reach Navis. Check its address and network connection."
  } finally {
    if ($reader -ne $null) { $reader.Close() }
    if ($response -ne $null) { $response.Close() }
  }

  if ([String]::IsNullOrEmpty($xml) -or $xml.Trim().Length -lt 50) {
    throw "Navis returned an empty or invalid response."
  }
  return $xml
}

$loopback = [System.Net.IPAddress]::Parse("127.0.0.1")
$listener = New-Object System.Net.Sockets.TcpListener($loopback, $port)

try {
  $listener.Start()
  Write-Host "[navis-relay] Listening on http://127.0.0.1:$port/invoices"
  Write-Host "[navis-relay] Navis settings loaded. Press Ctrl+C to stop."

  while ($true) {
    $client = $null
    $reader = $null
    try {
      $client = $listener.AcceptTcpClient()
      $client.ReceiveTimeout = 15000
      $stream = $client.GetStream()
      $stream.ReadTimeout = 15000
      $reader = New-Object System.IO.StreamReader($stream, [System.Text.Encoding]::ASCII)

      $requestLine = $reader.ReadLine()
      if ([String]::IsNullOrEmpty($requestLine)) { continue }
      $requestParts = $requestLine -split "\s+"
      if ($requestParts.Length -lt 2) {
        Send-RelayResponse -Stream $stream -StatusCode 400 -StatusText "Bad Request" -ContentType "text/plain; charset=utf-8" -Body "Invalid request." -Origin $null
        continue
      }

      $method = $requestParts[0].ToUpperInvariant()
      $path = ($requestParts[1] -split "\?", 2)[0]
      $headers = @{}
      while ($true) {
        $headerLine = $reader.ReadLine()
        if ($null -eq $headerLine -or $headerLine -eq "") { break }
        $separatorIndex = $headerLine.IndexOf(":")
        if ($separatorIndex -gt 0) {
          $headerName = $headerLine.Substring(0, $separatorIndex).Trim().ToLowerInvariant()
          $headers[$headerName] = $headerLine.Substring($separatorIndex + 1).Trim()
        }
      }

      $origin = $headers["origin"]
      $allowedOrigin = [String]$NavisRelayConfig["ALLOWED_ORIGIN"]
      if ($origin -ne $allowedOrigin) {
        Send-RelayResponse -Stream $stream -StatusCode 403 -StatusText "Forbidden" -ContentType "text/plain; charset=utf-8" -Body "Origin not allowed." -Origin $null
        continue
      }

      if ($method -eq "OPTIONS") {
        Send-RelayResponse -Stream $stream -StatusCode 204 -StatusText "No Content" -ContentType "text/plain; charset=utf-8" -Body "" -Origin $allowedOrigin -Preflight $true
        continue
      }

      if ($method -ne "GET") {
        Send-RelayResponse -Stream $stream -StatusCode 405 -StatusText "Method Not Allowed" -ContentType "text/plain; charset=utf-8" -Body "Method not allowed." -Origin $allowedOrigin
        continue
      }

      if ($path -eq "/health") {
        Send-RelayResponse -Stream $stream -StatusCode 200 -StatusText "OK" -ContentType "text/plain; charset=utf-8" -Body "LOCAL-OK" -Origin $allowedOrigin
        continue
      }

      if ($path -ne "/invoices") {
        Send-RelayResponse -Stream $stream -StatusCode 404 -StatusText "Not Found" -ContentType "text/plain; charset=utf-8" -Body "Not found." -Origin $allowedOrigin
        continue
      }

      try {
        $xml = Get-NavisXml
        Send-RelayResponse -Stream $stream -StatusCode 200 -StatusText "OK" -ContentType "application/xml; charset=utf-8" -Body $xml -Origin $allowedOrigin
      } catch {
        Send-RelayResponse -Stream $stream -StatusCode 502 -StatusText "Bad Gateway" -ContentType "text/plain; charset=utf-8" -Body $_.Exception.Message -Origin $allowedOrigin
      }
    } catch {
      Write-Host "[navis-relay] Request failed. Check the local connection and settings."
    } finally {
      if ($reader -ne $null) { $reader.Close() }
      if ($client -ne $null) { $client.Close() }
    }
  }
} finally {
  $listener.Stop()
}
