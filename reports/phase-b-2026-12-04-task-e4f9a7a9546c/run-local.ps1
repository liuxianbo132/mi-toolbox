$ErrorActionPreference = 'Stop'
$rsa = [System.Security.Cryptography.RSA]::Create(2048)
try {
    $request = [System.Security.Cryptography.X509Certificates.CertificateRequest]::new(
        'CN=localhost', $rsa, [System.Security.Cryptography.HashAlgorithmName]::SHA256,
        [System.Security.Cryptography.RSASignaturePadding]::Pkcs1
    )
    $san = [System.Security.Cryptography.X509Certificates.SubjectAlternativeNameBuilder]::new()
    $san.AddDnsName('localhost')
    $san.AddIpAddress([System.Net.IPAddress]::Loopback)
    $request.CertificateExtensions.Add($san.Build())
    $cert = $request.CreateSelfSigned([DateTimeOffset]::UtcNow.AddMinutes(-5), [DateTimeOffset]::UtcNow.AddDays(2))
    try {
        $parameters = $rsa.ExportParameters($true)
        function ConvertTo-Base64Url([byte[]] $Bytes) {
            [Convert]::ToBase64String($Bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_')
        }
        $material = @{
            der = [Convert]::ToBase64String($cert.RawData)
            jwk = @{
                kty = 'RSA'
                n = ConvertTo-Base64Url $parameters.Modulus
                e = ConvertTo-Base64Url $parameters.Exponent
                d = ConvertTo-Base64Url $parameters.D
                p = ConvertTo-Base64Url $parameters.P
                q = ConvertTo-Base64Url $parameters.Q
                dp = ConvertTo-Base64Url $parameters.DP
                dq = ConvertTo-Base64Url $parameters.DQ
                qi = ConvertTo-Base64Url $parameters.InverseQ
            }
        } | ConvertTo-Json -Compress
        $OutputEncoding = [System.Text.UTF8Encoding]::new($false)
        $material | node (Join-Path $PSScriptRoot 'verify-https.mjs')
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    } finally {
        $cert.Dispose()
    }
} finally {
    $rsa.Dispose()
}
