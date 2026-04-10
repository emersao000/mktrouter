const { execCommands } = require('../backend/services/mikrotikSSH');

execCommands({
  vpn_ip: '10.99.0.20',
  ssh_user: 'mkt-app',
  ssh_pass: 'admin',
  ssh_port: 22,
}, [
  '/ip firewall nat remove [find comment="mkt-virtual-192-1"]',
  '/ip firewall nat remove [find comment="mkt-vpn-to-lan-192-1"]',
  '/ip firewall filter remove [find comment="mkt-forward-virtual-192-1"]',
  '/ip firewall nat add chain=dstnat dst-address=100.66.20.0/24 action=netmap to-addresses=192.168.1.0/24 comment="mkt-virtual-192-1"',
  '/ip firewall nat add chain=srcnat src-address=10.99.0.0/24 dst-address=192.168.1.0/24 action=masquerade comment="mkt-vpn-to-lan-192-1"',
  '/ip firewall filter add chain=forward action=accept src-address=10.99.0.0/24 dst-address=192.168.1.0/24 comment="mkt-forward-virtual-192-1"',
  ':do { /ip firewall filter move [find comment="mkt-forward-virtual-192-1"] destination=0 } on-error={ }',
  '/ip firewall nat print detail where comment~"mkt-virtual-192-1|mkt-vpn-to-lan-192-1"',
  '/ip firewall filter print detail where comment="mkt-forward-virtual-192-1"',
], 30000)
  .then(result => console.log(JSON.stringify(result, null, 2)))
  .catch(err => {
    console.error(err.message);
    process.exit(1);
  });
