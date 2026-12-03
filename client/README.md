# StockSense frontend

This React and Vite app provides the manager and staff screens for inventory, shipments, and team membership. It uses Supabase for sign-in and the StockSense API for inventory operations.

## Local development

Follow the [project setup guide](../README.md#run-locally) to configure `client/.env.local` and start the API. Then run these commands from the `client` directory in a separate terminal.

```sh
npm ci
npm run dev
```

Open the [local website](http://localhost:5173). Run `npm run lint` to check the client with Oxlint or `npm run build` to create the production bundle in `dist`. For Vercel settings and the hosted API address, see the [deployment guide](../README.md#deployment).
