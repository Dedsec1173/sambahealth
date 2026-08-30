import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:qr_flutter/qr_flutter.dart';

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

class ShareCodeSheet extends StatelessWidget {
  const ShareCodeSheet({super.key, required this.grant});

  final AccessGrant grant;

  @override
  Widget build(BuildContext context) {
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
            'Show this at the counter',
            textAlign: TextAlign.center,
            style: GoogleFonts.fraunces(
              fontSize: 24,
              fontWeight: FontWeight.w600,
              color: AppColors.ink,
            ),
          ),
          const SizedBox(height: 6),
          Text(
            '${grant.providerName}  •  ${grant.role}',
            textAlign: TextAlign.center,
            style: GoogleFonts.manrope(
              color: AppColors.muted,
              fontWeight: FontWeight.w700,
            ),
          ),
          const SizedBox(height: 20),
          Container(
            padding: const EdgeInsets.all(18),
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(24),
              border: Border.all(color: AppColors.line),
              boxShadow: AppColors.softShadow,
            ),
            child: QrImageView(
              data: grant.shareCode,
              version: QrVersions.auto,
              size: 220,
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
          const SizedBox(height: 16),
          Text(
            grant.shareCode,
            style: GoogleFonts.manrope(
              fontSize: 18,
              fontWeight: FontWeight.w800,
              letterSpacing: 0.6,
              color: AppColors.forest,
            ),
          ),
          const SizedBox(height: 6),
          Text(
            'Scope: ${grant.scope}',
            textAlign: TextAlign.center,
            style: GoogleFonts.manrope(color: AppColors.muted),
          ),
          const SizedBox(height: 20),
          FilledButton(
            onPressed: () {
              Clipboard.setData(ClipboardData(text: grant.shareCode));
              ScaffoldMessenger.of(context).showSnackBar(
                SnackBar(content: Text('Copied: ${grant.shareCode}')),
              );
            },
            child: const Text('Copy code'),
          ),
          const SizedBox(height: 8),
          TextButton(
            onPressed: () => Navigator.of(context).pop(),
            child: const Text('Done'),
          ),
        ],
      ),
    );
  }
}
