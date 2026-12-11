import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:qr_flutter/qr_flutter.dart';

import '../../core/l10n/l10n_ext.dart';
import '../../core/state/session.dart';
import '../../core/theme/app_colors.dart';
import '../../core/widgets/widgets.dart';
import '../../data/models/models.dart';

Future<void> showShareCodeSheet(BuildContext context, AccessGrant grant) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    backgroundColor: AppColors.cream,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(28)),
    ),
    builder: (context) => ShareCodeSheet(grant: grant),
  );
}

class ShareCodeSheet extends ConsumerWidget {
  const ShareCodeSheet({super.key, required this.grant});

  final AccessGrant grant;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final phone = ref.watch(patientProvider).phone;
    final l10n = context.l10n;
    // Report D10: the sheet said "your doctor" for every role, even when the
    // patient had granted a pharmacist or laboratory.
    final role = grant.role.trim().toLowerCase();
    final title = switch (role) {
      'doctor' => l10n.shareTitleDoctor,
      'pharmacist' => l10n.shareTitlePharmacist,
      'laboratory' => l10n.shareTitleLaboratory,
      _ => l10n.shareTitleProvider,
    };
    final hint = switch (role) {
      'doctor' => l10n.shareHintDoctor,
      'pharmacist' => l10n.shareHintPharmacist,
      'laboratory' => l10n.shareHintLaboratory,
      _ => l10n.shareHintProvider,
    };

    return Padding(
      padding: EdgeInsets.fromLTRB(
        24,
        12,
        24,
        24 + MediaQuery.viewInsetsOf(context).bottom,
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(
            width: 40,
            height: 4,
            decoration: BoxDecoration(
              color: AppColors.line,
              borderRadius: BorderRadius.circular(99),
            ),
          ),
          const SizedBox(height: 20),
          const SambaMark(size: 56, ring: true),
          const SizedBox(height: 16),
          Text(
            title,
            textAlign: TextAlign.center,
            style: GoogleFonts.fraunces(
              fontSize: 24,
              fontWeight: FontWeight.w600,
              color: AppColors.ink,
            ),
          ),
          const SizedBox(height: 6),
          Text(
            l10n.shareAccessLine(l10n.roleLabel(grant.role), grant.providerName),
            textAlign: TextAlign.center,
            style: GoogleFonts.manrope(
              color: AppColors.muted,
              fontWeight: FontWeight.w700,
            ),
          ),
          const SizedBox(height: 16),
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              color: AppColors.mintSoft,
              borderRadius: BorderRadius.circular(18),
            ),
            child: Column(
              children: [
                Text(
                  l10n.consentShareCodeLabel,
                  style: GoogleFonts.manrope(
                    fontSize: 11,
                    fontWeight: FontWeight.w800,
                    letterSpacing: 0.12,
                    color: AppColors.forest,
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  grant.shareCode,
                  textAlign: TextAlign.center,
                  style: GoogleFonts.manrope(
                    fontSize: 26,
                    fontWeight: FontWeight.w800,
                    letterSpacing: 1,
                    color: AppColors.forestDeep,
                  ),
                ),
                const SizedBox(height: 8),
                Text(
                  l10n.sharePhone(phone),
                  style: GoogleFonts.manrope(
                    fontWeight: FontWeight.w700,
                    color: AppColors.ink,
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 16),
          Container(
            padding: const EdgeInsets.all(18),
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(24),
              border: Border.all(color: AppColors.line),
              boxShadow: AppColors.softShadow,
            ),
            child: QrImageView(
              data: '${grant.shareCode}|$phone',
              version: QrVersions.auto,
              size: 200,
              backgroundColor: Colors.white,
              eyeStyle: const QrEyeStyle(
                eyeShape: QrEyeShape.square,
                color: AppColors.forest,
              ),
              dataModuleStyle: const QrDataModuleStyle(
                dataModuleShape: QrDataModuleShape.square,
                color: AppColors.forest,
              ),
            ),
          ),
          const SizedBox(height: 12),
          Text(
            hint,
            textAlign: TextAlign.center,
            style: GoogleFonts.manrope(color: AppColors.muted, height: 1.45),
          ),
          const SizedBox(height: 18),
          FilledButton(
            onPressed: () {
              Clipboard.setData(ClipboardData(text: grant.shareCode));
              ScaffoldMessenger.of(context).showSnackBar(
                SnackBar(content: Text(l10n.consentCopied(grant.shareCode))),
              );
            },
            child: Text(l10n.consentCopyCode),
          ),
          const SizedBox(height: 8),
          TextButton(
            onPressed: () => Navigator.of(context).pop(),
            child: Text(l10n.shareDone),
          ),
        ],
      ),
    );
  }
}
