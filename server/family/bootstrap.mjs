import { digest, secret } from './credentials.mjs';
const url = new URL(process.argv[2]);
if (url.protocol !== 'https:' || url.pathname !== '/' || url.search || url.hash || url.username || url.password)
  throw Error('Use the HTTPS origin of the family site.');
const token = secret();
console.log('Set the FAMILY_ADMIN_HASH Worker secret to', await digest(token));
console.log('Privately open this single-use administrator link on your device', url.origin + '/#admin=' + token);
