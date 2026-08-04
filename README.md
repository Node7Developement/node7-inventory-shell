[README.md](https://github.com/user-attachments/files/30705953/README.md)
[README.md](https://github.com/user-attachments/files/30684674/README.md)
# node7-inventory-shell

Passive NUI presentation resource for `node7-inventory`.

- Does not register inventory commands.# node7-inventory-shell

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


## 4.1.3 image stability fix

Unchanged inventory slots are reconciled in place so moving one item does not reload every item image. Successful cross-resource image sources are remembered and reused.

- Does not contain preview/demo inventory data.
- Does not open itself.
- Receives live payloads only through the `OpenShell` and `UpdateShell` exports.
- Sends UI actions back to `node7-inventory` through `HandleShellAction`.

Start order:

```cfg
ensure node7-inventory-shell
ensure node7-inventory
```
