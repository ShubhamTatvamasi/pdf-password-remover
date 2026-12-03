# QPDF security regression fixtures

These small crafted PDFs come from the upstream QPDF test suite (Apache-2.0):

- `png-row-overflow.pdf`: upstream `issue-1688c.pdf`, introduced with the PNG predictor heap-buffer-overflow fix in commit [42e2c965](https://github.com/qpdf/qpdf/commit/42e2c965d7d66220ae9d81c79acff5475f57baf3).
- `linearization-count-overflow.pdf`: upstream `linearization-nshared-total.pdf`, introduced with the linearization hint-table memory-exhaustion fix in commit [1894bd5a](https://github.com/qpdf/qpdf/commit/1894bd5a3e12aafe1624d92b5eff9ad1ca6024ee).

They are non-executable documents used only to verify that this application's command path does not invoke the vulnerable optional decoder or linearization-check functionality.
