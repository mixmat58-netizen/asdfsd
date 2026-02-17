# Oracle deploy

1. Create an Oracle Always Free Ubuntu VM and open inbound ports 80/443 in VCN security list.
2. Point your domain A record to VM public IPv4.
3. From project root run:

```powershell
powershell -ExecutionPolicy Bypass -File .\deploy\oracle\deploy_oracle.ps1 `
  -HostIp "<VM_PUBLIC_IP>" `
  -SshKey "C:\path\to\oracle_key.pem" `
  -Domain "chat.example.com" `
  -Email "you@example.com" `
  -SshUser "ubuntu"
```

After success your server URL is:

`https://chat.example.com`

WebSocket URL auto-works over `wss://chat.example.com/ws`.
