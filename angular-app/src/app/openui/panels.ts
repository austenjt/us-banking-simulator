import { ChangeDetectionStrategy, Component, Directive, Input } from '@angular/core';
import { BankBranch } from '../components/bank-branch/bank-branch';
import { Business } from '../components/business/business';
import { Customer } from '../components/customer/customer';
import { FederalReserve } from '../components/federal-reserve/federal-reserve';
import { MoneySupply } from '../components/money-supply/money-supply';
import { PrimaryDealer } from '../components/primary-dealer/primary-dealer';
import { Timeline } from '../components/timeline/timeline';
import { TransactionLog } from '../components/transaction-log/transaction-log';
import { Treasury } from '../components/treasury/treasury';
import { Walkthrough } from '../components/walkthrough/walkthrough';
import { BankId } from '../models/simulation.models';

/**
 * The renderer sets these three inputs on every component it creates. The adapters
 * below add nothing else: each panel reads live state from SimulationService.
 */
@Directive()
export abstract class OpenUiAdapter<P = object> {
  @Input() props: P | null = null;
  @Input() renderNode: ((value: unknown) => unknown) | null = null;
  @Input() statementId: string | undefined = undefined;
}

@Component({
  selector: 'app-openui-customer-panel',
  imports: [Customer],
  template: '@if (props) {<app-customer [customerId]="props.customerId" />}',
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class CustomerPanel extends OpenUiAdapter<{ customerId: number }> {}

@Component({
  selector: 'app-openui-business-panel',
  imports: [Business],
  template: '<app-business />',
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class BusinessPanel extends OpenUiAdapter {}

@Component({
  selector: 'app-openui-bank-panel',
  imports: [BankBranch],
  template: '@if (props) {<app-bank-branch [bankId]="props.bankId" />}',
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class BankPanel extends OpenUiAdapter<{ bankId: BankId }> {}

@Component({
  selector: 'app-openui-dealer-panel',
  imports: [PrimaryDealer],
  template: '<app-primary-dealer />',
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class DealerPanel extends OpenUiAdapter {}

@Component({
  selector: 'app-openui-fed-panel',
  imports: [FederalReserve],
  template: '<app-federal-reserve />',
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class FedPanel extends OpenUiAdapter {}

@Component({
  selector: 'app-openui-treasury-panel',
  imports: [Treasury],
  template: '<app-treasury />',
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class TreasuryPanel extends OpenUiAdapter {}

@Component({
  selector: 'app-openui-money-supply-panel',
  imports: [MoneySupply],
  template: '<app-money-supply />',
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class MoneySupplyPanel extends OpenUiAdapter {}

@Component({
  selector: 'app-openui-time-panel',
  imports: [Timeline],
  template: '<app-timeline />',
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class TimePanel extends OpenUiAdapter {}

@Component({
  selector: 'app-openui-log-panel',
  imports: [TransactionLog],
  template: '<app-transaction-log />',
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class LogPanel extends OpenUiAdapter {}

@Component({
  selector: 'app-openui-walkthrough-panel',
  imports: [Walkthrough],
  template: '<app-walkthrough />',
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class WalkthroughPanel extends OpenUiAdapter {}
