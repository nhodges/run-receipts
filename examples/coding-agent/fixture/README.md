# invoicing

Tiny invoice math used by the billing service.

## Usage

```js
import { total } from "./src/invoice.js";
total([{ price: 19.99, qty: 3 }], { taxRate: 0.21 });
```
