# environment-monitoring

Live ESP32 and DHT11 dashboard for a computer and a phone. The hosted site reads the public MQTT broker, so it does not need Node-RED on the server.

## Vercel

1. Import this repository in Vercel.
2. Framework preset: Other.
3. Build command: `npm run build`
4. Output directory: `public`
5. Deploy.

The page subscribes to `rpcollege/esp32/#` and `rp-kigali/esp32/#` on `wss://broker.emqx.io:8084/mqtt`.

## Local preview

```powershell
node server.js
```

Open http://127.0.0.1:5500
