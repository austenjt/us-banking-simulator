/** The whole dashboard in OpenUI Lang. Hand-written: no model or backend is involved. */
export const dashboard = `
root = Dashboard(time, [customers, bank, dealer, fed, government], ledger)
time = TimePanel()
customers = Stack([customer1, customer2, business])
customer1 = CustomerPanel(1)
customer2 = CustomerPanel(2)
business = BusinessPanel()
bank = BankPanel()
dealer = DealerPanel()
fed = FedPanel()
government = Stack([treasury, moneySupply])
treasury = TreasuryPanel()
moneySupply = MoneySupplyPanel()
ledger = LogPanel()
`.trim();
