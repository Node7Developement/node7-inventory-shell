[README.md](https://github.com/user-attachments/files/30684674/README.md)
# node7-inventory-shell

Passive NUI presentation resource for `node7-inventory`.

- Does not register inventory commands.
- Does not contain preview/demo inventory data.
- Does not open itself.
- Receives live payloads only through the `OpenShell` and `UpdateShell` exports.
- Sends UI actions back to `node7-inventory` through `HandleShellAction`.

Start order:

```cfg
ensure node7-inventory-shell
ensure node7-inventory
```
