// En el build no se necesitan conexiones con servicios, catálogos ni ERP.
const net = require('node:net');
const original = net.Socket.prototype.connect;
net.Socket.prototype.connect = function(...args) {
  const options = Array.isArray(args[0]) ? args[0][0] : args[0];
  if (options?.path && typeof options.path === 'string' && !options.port) {
    return original.apply(this,args);
  }
  throw new Error('Red deshabilitada para compilar la copia');
};
