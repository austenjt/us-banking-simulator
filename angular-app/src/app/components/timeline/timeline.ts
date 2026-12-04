import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { PolicySettings } from '../../models/simulation.models';
import { MAX_MONTHS, SimulationService, simDate } from '../../services/simulation.service';
import { EXPERIMENTS } from '../../simulation/experiments';
import { ActionButton } from '../../ui/action-button';
import { formatValue } from '../../ui/format';
import { ChartSeries, LineChart } from '../../ui/line-chart';
import { LineMarks } from '../../ui/line-marks';

type Switch = 'fedBuysNewDebt' | 'jobLoss' | 'depositInsurance';
type Behaviour = Exclude<keyof PolicySettings, Switch>;

interface Slider {
  key: Behaviour;
  label: string;
  min: number;
  max: number;
  step: number;
  unit: 'percent' | 'dollars';
}

const SLIDERS: Slider[] = [
  { key: 'newBorrowing', label: 'New borrowing a year', min: 0, max: 25, step: 1, unit: 'percent' },
  { key: 'repayment', label: 'Principal repaid a year', min: 0, max: 30, step: 1, unit: 'percent' },
  { key: 'saving', label: 'Take-home pay saved', min: 0, max: 50, step: 1, unit: 'percent' },
  { key: 'bankSpending', label: 'Bank income spent', min: 0, max: 100, step: 5, unit: 'percent' },
  { key: 'deficit', label: 'Deficit a month', min: -1000, max: 3000, step: 100, unit: 'dollars' },
  {
    key: 'homeValue',
    label: 'Foreclosed home is worth',
    min: 0,
    max: 100,
    step: 5,
    unit: 'percent',
  },
];

const SWITCHES: { key: Switch; label: string }[] = [
  { key: 'fedBuysNewDebt', label: 'The Fed ends up holding new T-bills' },
  { key: 'jobLoss', label: 'Customer 1 is out of work' },
  { key: 'depositInsurance', label: 'Deposits are insured (FDIC)' },
];

/** Time controls, experiments and the story of money against debt. */
@Component({
  selector: 'app-timeline',
  imports: [ActionButton, LineChart],
  templateUrl: './timeline.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['../../ui/panel.css', './timeline.css'],
})
export class Timeline {
  protected sim = inject(SimulationService);

  protected readonly experiments = EXPERIMENTS;
  protected readonly sliders = SLIDERS;
  protected readonly switches = SWITCHES;
  protected readonly maxMonths = MAX_MONTHS;
  protected readonly dateOf = simDate;

  /** The sliders and charts can be put away to bring the balance sheets into view. */
  protected readonly chartsShown = signal(true);
  private readonly marks = inject(LineMarks);
  protected readonly chartsOnScreen = computed(() => this.chartsShown() || this.marks.timeShown());

  protected readonly experiment = computed(() =>
    EXPERIMENTS.find((e) => e.id === this.sim.experimentId()),
  );

  protected readonly gap = computed(() => {
    const gap = this.sim.repaymentGap();
    return {
      needed: formatValue(gap.needed, 'money'),
      parts: `${formatValue(gap.debt, 'money')} debt + ${formatValue(gap.interest, 'money')} interest`,
      money: formatValue(gap.money, 'money'),
      short: gap.shortfall > 0,
      difference: formatValue(Math.abs(gap.shortfall), 'money'),
    };
  });

  protected readonly months = computed(() => this.sim.history().map((s) => s.month));

  // Colours checked for colour-blind separation; they are named in a legend and on the lines.
  protected readonly debtSeries = computed<ChartSeries[]>(() => {
    const history = this.sim.history();
    return [
      {
        name: 'Total debt',
        color: '#257de0',
        values: history.map((s) => s.privateDebt + s.governmentDebt),
      },
      { name: 'Money (M1)', color: '#f47230', values: history.map((s) => s.money) },
      { name: 'Private debt', color: '#00b894', values: history.map((s) => s.privateDebt) },
      { name: 'Govt debt', color: '#f2a600', values: history.map((s) => s.governmentDebt) },
    ];
  });

  // Wages and missed payments belong to a month that has passed, so month 0 has none.
  protected readonly flowMonths = computed(() => this.months().slice(1));

  protected readonly flowSeries = computed<ChartSeries[]>(() => {
    const history = this.sim.history().slice(1);
    return [
      { name: 'Wages', color: '#6a4ce2', values: history.map((s) => s.wages) },
      { name: 'Missed', color: '#ec4647', values: history.map((s) => s.missedPayments) },
    ];
  });

  protected shown(slider: Slider): string {
    const value = this.sim.settings()[slider.key];
    if (slider.unit === 'percent') return `${value}%`;
    return value < 0 ? `${formatValue(-value, 'money')} surplus` : formatValue(value, 'money');
  }

  protected slide(key: Behaviour, event: Event): void {
    this.sim.updateSettings({ [key]: Number((event.target as HTMLInputElement).value) });
  }

  protected toggle(key: Switch, event: Event): void {
    this.sim.updateSettings({ [key]: (event.target as HTMLInputElement).checked });
  }

  protected choose(event: Event): void {
    this.sim.startExperiment((event.target as HTMLSelectElement).value);
  }
}
