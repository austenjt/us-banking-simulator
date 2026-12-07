/** The whole dashboard in OpenUI Lang. Hand-written: no model or backend is involved. */
export const dashboard = `
root = Dashboard([customers, bankA, bankB, dealer, fed, treasury], time, ledger, guide)
customers = Stack([customer1, customer2, business])
customer1 = CustomerPanel(1)
customer2 = CustomerPanel(2)
business = BusinessPanel()
bankA = BankPanel("A")
bankB = BankPanel("B")
dealer = DealerPanel()
fed = FedPanel()
treasury = TreasuryPanel()
time = TimePanel()
ledger = LogPanel()
guide = WalkthroughPanel()
`.trim();
