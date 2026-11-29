import './env.js';
import { buildApp } from './app.js';

const port = Number(process.env.PORT ?? 3001);
const host = process.env.HOST ?? '0.0.0.0';

const { app } = buildApp();

app
  .listen({ port, host })
  .then(() => {
    console.log(`Crestview Underwriting Desk API listening on http://localhost:${port}`);
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
