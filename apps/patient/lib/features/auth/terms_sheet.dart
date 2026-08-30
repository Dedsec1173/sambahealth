import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

import '../../core/theme/app_colors.dart';
import '../../core/widgets/widgets.dart';

const termsSections = <({String title, String body})>[
  (
    title: '1. Purpose of the service',
    body:
        'Samba Health is a digital health wallet that stores your medical visits, prescriptions, laboratory results and vaccinations. The application helps you consult your record, manage access consents and receive explanations in plain language.',
  ),
  (
    title: '2. Your health data',
    body:
        'Your data belongs to you. Samba Health processes your information only to provide the wallet, consent management and companion features. Data is stored securely and access by a care provider always requires your explicit consent.',
  ),
  (
    title: '3. Consent and sharing',
    body:
        'When you grant access to a doctor, pharmacist or laboratory, you choose the scope and duration. Every access is logged. You may revoke a consent at any time from the Access screen.',
  ),
  (
    title: '4. AI companion',
    body:
        'The AI companion explains medical information in simple terms. It does not diagnose, prescribe or replace a qualified health professional. In case of emergency, contact emergency services or go to the nearest facility.',
  ),
  (
    title: '5. Account security',
    body:
        'You are responsible for keeping your PIN confidential. Do not share your wallet credentials. If you suspect unauthorised access, revoke active consents and contact support immediately.',
  ),
  (
    title: '6. Demo build',
    body:
        'This version is a demonstration build (v0.1.0). It is not intended for clinical production use without validation by the project team and relevant health authorities.',
  ),
];

Future<bool?> showTermsSheet(BuildContext context) {
  return showModalBottomSheet<bool>(
    context: context,
    isScrollControlled: true,
    backgroundColor: AppColors.cream,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(28)),
    ),
    builder: (context) => const TermsSheet(),
  );
}

class TermsSheet extends StatelessWidget {
  const TermsSheet({super.key});

  @override
  Widget build(BuildContext context) {
    return DraggableScrollableSheet(
      expand: false,
      initialChildSize: 0.88,
      minChildSize: 0.55,
      maxChildSize: 0.95,
      builder: (context, scrollController) {
        return Column(
          children: [
            const SizedBox(height: 10),
            Container(
              width: 40,
              height: 4,
              decoration: BoxDecoration(
                color: AppColors.line,
                borderRadius: BorderRadius.circular(99),
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(22, 18, 22, 8),
              child: Row(
                children: [
                  const IconTile(
                    icon: Icons.gavel_rounded,
                    tint: AppColors.infoSoft,
                    color: AppColors.info,
                    size: 42,
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Terms & conditions',
                          style: GoogleFonts.fraunces(
                            fontSize: 22,
                            fontWeight: FontWeight.w600,
                            color: AppColors.ink,
                          ),
                        ),
                        Text(
                          'Please read before creating your wallet',
                          style: GoogleFonts.manrope(
                            color: AppColors.muted,
                            fontSize: 13,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            Expanded(
              child: ListView(
                controller: scrollController,
                padding: const EdgeInsets.fromLTRB(22, 4, 22, 12),
                children: [
                  for (final section in termsSections)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 16),
                      child: SambaCard(
                        padding: const EdgeInsets.all(16),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              section.title,
                              style: GoogleFonts.manrope(
                                fontWeight: FontWeight.w800,
                                fontSize: 14.5,
                                color: AppColors.forest,
                              ),
                            ),
                            const SizedBox(height: 6),
                            Text(
                              section.body,
                              style: GoogleFonts.manrope(
                                height: 1.55,
                                fontSize: 14,
                                color: AppColors.ink,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                ],
              ),
            ),
            Padding(
              padding: EdgeInsets.fromLTRB(
                22,
                8,
                22,
                16 + MediaQuery.viewPaddingOf(context).bottom,
              ),
              child: FilledButton.icon(
                onPressed: () => Navigator.of(context).pop(true),
                icon: const Icon(Icons.check_circle_rounded, size: 20),
                label: const Text('I accept the terms'),
              ),
            ),
          ],
        );
      },
    );
  }
}
