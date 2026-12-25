import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:samba_health/core/l10n/l10n_ext.dart';
import 'package:samba_health/data/models/care_network.dart';

void main() {
  final fr = lookupAppLocalizations(const Locale('fr'));
  final en = lookupAppLocalizations(const Locale('en'));

  test('access log lines keep the name instead of a literal \$1', () {
    expect(
      fr.logAction('Cancelled visit for Dr. Sarah Essomba'),
      'Visite annulée pour Dr. Sarah Essomba',
    );
    expect(
      fr.logAction('Declined visit request for Dr. Sarah Essomba'),
      'Demande de visite refusée pour Dr. Sarah Essomba',
    );
    expect(
      fr.logAction('Proposed visit time 2026-12-31T10:00:00.000Z'),
      'Horaire de visite proposé : 2026-12-31T10:00:00.000Z',
    );
    expect(
      fr.logAction('Opened availability chat with Dr. Sarah Essomba'),
      'Discussion de disponibilité ouverte avec Dr. Sarah Essomba',
    );
  });

  test('booked lab line translates the exam name and uses chez', () {
    expect(
      fr.logAction(
        'Booked Malaria test (thick smear or rapid test) at QA Lab TestSprite',
      ),
      'Réservation : Paludisme (goutte épaisse ou TDR) chez QA Lab TestSprite',
    );
  });

  test('lab exam titles and values show in French in the results list', () {
    expect(
      fr.recordTitle('Malaria test (thick smear or rapid test)'),
      'Paludisme (goutte épaisse ou TDR)',
    );
    expect(fr.recordTitle('Fasting blood glucose'), 'Glycémie à jeun');
    expect(fr.resultText('Negative'), 'Négatif');
    expect(fr.resultText('Malaria rapid test negative'), 'Malaria rapid test négatif');
  });

  test('a lab account specialty reads Laboratoire, not Laboratory', () {
    expect(fr.specialtyLabel('Laboratory'), 'Laboratoire');
    expect(en.specialtyLabel('Laboratory'), 'Laboratory');
  });

  test('billing labels, methods and amounts are localized', () {
    expect(
      fr.billingServiceLabel('Consultation - blood pressure follow-up'),
      'Consultation – suivi de la tension artérielle',
    );
    expect(fr.billingServiceLabel('Laboratory panel'), 'Bilan de laboratoire');
    expect(fr.billingMethodLabel('card'), 'Carte');
    expect(fr.billingMethodLabel('mobile_money'), 'Mobile money');
    expect(formatFcfa(5500), isNot(contains(',')));
    expect(formatFcfa(5500), endsWith('FCFA'));
  });
}
