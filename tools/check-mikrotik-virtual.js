const { execCommands } = require('../backend/services/mikrotikSSH');

execCommands({
  vpn_ip: '10.99.0.20',
  ssh_user: 'mkt-app',
  ssh_pass: 'admin',
  ssh_port: 22,
}, [
  '/ip firewall nat print detail where comment~"mkt-virtual|mkt-vpn-to-lan"',
  '/ip firewall filter print detail where comment~"mkt-forward"',
  '/ip route print detail where dst-address~"100"',
], 30000)
  .then(result => console.log(JSON.stringify(result, null, 2)))
  .catch(err => {
    console.error(err.message);
    process.exit(1);
  });
