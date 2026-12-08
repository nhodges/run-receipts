import { test } from "node:test";
import assert from "node:assert/strict";
import { subtotal, total } from "../src/invoice.js";

test("empty invoice is zero", () => assert.equal(total([]), 0));
test("single line", () => assert.equal(total([{ price: 10, qty: 2 }]), 20));
test("adds tax", () => assert.equal(total([{ price: 100, qty: 1 }], { taxRate: 0.21 }), 121));
test("subtotal of cents lines is exact", () => assert.equal(subtotal([{ price: 0.1, qty: 1 }, { price: 0.2, qty: 1 }]), 0.3));
test("rounds each line half-up to the cent", () => assert.equal(total([{ price: 1.005, qty: 1 }]), 1.01));
test("many small lines do not drift", () => assert.equal(total(Array.from({ length: 10 }, () => ({ price: 0.1, qty: 1 }))), 1));
test("tax on 19.99 x 3", () => assert.equal(total([{ price: 19.99, qty: 3 }], { taxRate: 0.21 }), 72.56));
test("tax-inclusive prices are not taxed twice", () => assert.equal(total([{ price: 121, qty: 1 }], { taxRate: 0.21, inclusive: true }), 121));
test("tax-inclusive reports the tax part", () => assert.deepEqual(total([{ price: 121, qty: 1 }], { taxRate: 0.21, inclusive: true, breakdown: true }), { net: 100, tax: 21, gross: 121 }));
