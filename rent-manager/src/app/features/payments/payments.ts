import { Component } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

@Component({
  selector: 'app-payments',
  imports: [TranslatePipe],
  template: `<h2>{{ 'nav.payments' | translate }}</h2><p>{{ 'common.comingSoon' | translate }}</p>`,
})
export class Payments {}
