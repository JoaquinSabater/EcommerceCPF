import mysql from 'mysql2/promise';


// La rama de ensayo solo puede usar un socket de la copia aislada cuando se activa el invitado.
const guestLab = process.env.GUEST_CART_ENABLED === '1';
const socketPath = process.env.GUEST_TEST_SOCKET;
if (guestLab && (!socketPath?.startsWith('/') || process.env.DATABASE_NAME !== 'cpf_carrito_ensayo'
    || process.env.DATABASE_HOST || !process.env.DATABASE_USER || process.env.DATABASE_USER === 'root')) {
  throw new Error('Revisar conexión de la copia de ensayo');
}
export const db = mysql.createPool({
  ...(guestLab ? {socketPath} : {}),
  host: process.env.DATABASE_HOST,
  user: process.env.DATABASE_USER,
  password: process.env.DATABASE_PASSWORD,
  database: process.env.DATABASE_NAME,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
});