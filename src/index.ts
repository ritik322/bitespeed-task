import express from 'express';
import { handleIdentify } from './controller';

const app = express();
const port = process.env.PORT || 3000;

app.use(express.json());

app.post('/identify', handleIdentify);

app.listen(port, () => {
  console.log(`Server running on http://localhost:${port}`);
});