# NODE7 Inventory Shell Recipe

This resource is the passive NUI presentation layer for `node7-inventory`.
It does not register commands, generate inventory data, or open itself.

## Start order

```cfg
ensure node7-inventory-shell
ensure node7-inventory
```

`node7-inventory` owns item data, inventory state, movement, drops, stashes, shops, trades, and item images. The shell only renders received data and returns UI actions.
