import { ChangeDetectionStrategy, Component, input, signal } from '@angular/core';
import { OpenUiRendererComponent, type OpenUIError } from '@openuidev/angular-lang';
import { library } from './library';

/** Renders one OpenUI Lang layout and lists anything the renderer rejects. */
@Component({
  selector: 'app-openui-panel',
  imports: [OpenUiRendererComponent],
  template: `
    <openui-renderer [library]="library" [response]="layout()" (error)="errors.set($event)" />
    @if (errors().length) {
      <ul class="openui-errors" role="alert">
        @for (error of errors(); track $index) {
          <li>{{ error.message }}</li>
        }
      </ul>
    }
  `,
  styles: ':host { display: block; }',
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class OpenUiPanel {
  readonly layout = input.required<string>();
  protected readonly library = library;
  protected readonly errors = signal<OpenUIError[]>([]);
}
