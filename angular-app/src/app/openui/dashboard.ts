/** The whole dashboard in OpenUI Lang. Hand-written: no model or backend is involved. */
export const dashboard = `
root = Dashboard(time, [atBankA, bankA, bankB, atBankB, fed, government], ledger, guide)
time = TimePanel()
atBankA = Stack([customer1, business])
customer1 = CustomerPanel(1)
business = BusinessPanel()
bankA = BankPanel("A")
bankB = BankPanel("B")
atBankB = Stack([customer2, dealer])
customer2 = CustomerPanel(2)
dealer = DealerPanel()
fed = FedPanel()
government = Stack([treasury, moneySupply])
treasury = TreasuryPanel()
moneySupply = MoneySupplyPanel()
ledger = LogPanel()
guide = WalkthroughPanel()
`.trim();
