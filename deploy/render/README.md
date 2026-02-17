# Deploy to Render

## What is already configured
- `render.yaml` in project root
- Server listens on Render port (`process.env.PORT`)
- Internal HTTPS disabled on Render (`OKMESS_HTTPS=0`)

## Deploy steps
1. Push this project to GitHub.
2. In Render: `New +` -> `Blueprint`.
3. Select your GitHub repo and branch.
4. Confirm deploy. Render will create service `okmess-server`.
5. Wait for status `Live`.

## Result URL
- You will get URL like: `https://okmess-server-xxxx.onrender.com`
- App client and WS use the same host automatically.

## Important free plan limitations
- Service sleeps after inactivity.
- Cold start can take up to about 1 minute.
- Local files/DB can be reset on redeploy/restart on free environment.
