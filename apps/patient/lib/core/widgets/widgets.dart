import 'dart:convert';
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

import '../../data/models/models.dart';
import '../l10n/l10n_ext.dart';
import '../theme/app_colors.dart';
import 'motion.dart';

abstract final class AppImages {
  static const logo = 'assets/brand/logo.png';
  static const pattern = 'assets/images/pattern-forest.png';
  static const avatar = 'assets/images/avatar-amina.png';
  static const onboardingWallet = 'assets/images/onboarding-wallet.png';
  static const onboardingConsent = 'assets/images/onboarding-consent.png';
  static const onboardingCompanion = 'assets/images/onboarding-companion.png';
}

/// Soft cream canvas with slow drifting colour pools behind every screen.
class SambaBackground extends StatelessWidget {
  const SambaBackground({super.key, required this.child, this.hero = false});

  final Widget child;
  final bool hero;

  @override
  Widget build(BuildContext context) {
    if (hero) {
      return Stack(
        fit: StackFit.expand,
        children: [
          const DecoratedBox(
            decoration: BoxDecoration(gradient: AppColors.heroGradient),
          ),
          Opacity(
            opacity: 0.5,
            child: Image.asset(AppImages.pattern, fit: BoxFit.cover),
          ),
          child,
        ],
      );
    }

    return Stack(
      fit: StackFit.expand,
      children: [
        const DecoratedBox(
          decoration: BoxDecoration(gradient: AppColors.canvasGradient),
        ),
        Positioned(
          top: -120,
          left: -80,
          child: Drift(
            seconds: 9,
            child: _Pool(
              size: 300,
              color: AppColors.infoSoft.withValues(alpha: 0.9),
            ),
          ),
        ),
        Positioned(
          top: 140,
          right: -110,
          child: Drift(
            seconds: 11,
            distance: 16,
            child: _Pool(
              size: 280,
              color: AppColors.mint.withValues(alpha: 0.75),
            ),
          ),
        ),
        const Positioned(
          bottom: -90,
          left: 20,
          child: Drift(
            seconds: 13,
            distance: 10,
            child: _Pool(size: 260, color: AppColors.mintSoft),
          ),
        ),
        child,
      ],
    );
  }
}

class _Pool extends StatelessWidget {
  const _Pool({required this.size, required this.color});

  final double size;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        gradient: RadialGradient(colors: [color, color.withValues(alpha: 0)]),
      ),
    );
  }
}

/// Forest panel carrying the woven pattern. Used for every dark surface.
class PatternPanel extends StatelessWidget {
  const PatternPanel({
    super.key,
    required this.child,
    this.padding = const EdgeInsets.all(20),
    this.radius = 26,
  });

  final Widget child;
  final EdgeInsetsGeometry padding;
  final double radius;

  @override
  Widget build(BuildContext context) {
    return Container(
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(radius),
        boxShadow: [
          BoxShadow(
            color: AppColors.forest.withValues(alpha: 0.3),
            blurRadius: 32,
            offset: const Offset(0, 12),
          ),
          BoxShadow(
            color: AppColors.forestDeep.withValues(alpha: 0.15),
            blurRadius: 12,
            offset: const Offset(0, 4),
          ),
        ],
      ),
      child: ClipRRect(
        borderRadius: BorderRadius.circular(radius),
        child: DecoratedBox(
          decoration: const BoxDecoration(
            gradient: AppColors.heroGradient,
          ),
          child: Stack(
            children: [
              Positioned.fill(
                child: Opacity(
                  opacity: 0.35,
                  child: Image.asset(AppImages.pattern, fit: BoxFit.cover),
                ),
              ),
              Positioned(
                top: -40,
                right: -30,
                child: Container(
                  width: 140,
                  height: 140,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    gradient: RadialGradient(
                      colors: [
                        Colors.white.withValues(alpha: 0.08),
                        Colors.white.withValues(alpha: 0),
                      ],
                    ),
                  ),
                ),
              ),
              Positioned(
                bottom: -20,
                left: -20,
                child: Container(
                  width: 100,
                  height: 100,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    gradient: RadialGradient(
                      colors: [
                        Colors.white.withValues(alpha: 0.06),
                        Colors.white.withValues(alpha: 0),
                      ],
                    ),
                  ),
                ),
              ),
              Padding(padding: padding, child: child),
            ],
          ),
        ),
      ),
    );
  }
}

class SambaMark extends StatelessWidget {
  const SambaMark({
    super.key,
    this.size = 64,
    this.glow = true,
    this.ring = false,
  });

  final double size;
  final bool glow;
  final bool ring;

  @override
  Widget build(BuildContext context) {
    final radius = BorderRadius.circular(size * 0.28);
    return UnconstrainedBox(
      alignment: Alignment.centerLeft,
      child: Container(
        width: size,
        height: size,
        decoration: BoxDecoration(
          borderRadius: radius,
          boxShadow: glow ? AppColors.forestShadow : null,
          border: ring
              ? Border.all(color: AppColors.gold.withValues(alpha: 0.75), width: 2)
              : null,
        ),
        child: ClipRRect(
          borderRadius: radius,
          child: Image.asset(
            AppImages.logo,
            width: size,
            height: size,
            fit: BoxFit.cover,
            filterQuality: FilterQuality.high,
            semanticLabel: 'Samba Health logo',
            errorBuilder: (context, error, stackTrace) => DecoratedBox(
              decoration: BoxDecoration(
                gradient: AppColors.heroGradient,
                borderRadius: radius,
              ),
              child: Center(
                child: Text(
                  'S',
                  style: GoogleFonts.fraunces(
                    color: Colors.white,
                    fontSize: size * 0.42,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class SambaCard extends StatelessWidget {
  const SambaCard({
    super.key,
    required this.child,
    this.padding = const EdgeInsets.all(20),
    this.onTap,
    this.accent,
  });

  final Widget child;
  final EdgeInsetsGeometry padding;
  final VoidCallback? onTap;
  final Color? accent;

  @override
  Widget build(BuildContext context) {
    final surface = Container(
      width: double.infinity,
      padding: padding,
      decoration: BoxDecoration(
        color: AppColors.cream,
        borderRadius: BorderRadius.circular(24),
        border: Border.all(color: AppColors.line.withValues(alpha: 0.8)),
        boxShadow: AppColors.softShadow,
      ),
      child: child,
    );

    final body = accent == null
        ? surface
        : ClipRRect(
            borderRadius: BorderRadius.circular(24),
            child: Stack(
              children: [
                surface,
                Positioned(
                  left: 0,
                  top: 0,
                  bottom: 0,
                  child: Container(width: 5, color: accent),
                ),
              ],
            ),
          );

    if (onTap == null) return body;
    return Pressable(onTap: onTap, child: body);
  }
}

/// Compact call-to-action shown while a phone or email is still unverified.
class VerificationBanner extends StatelessWidget {
  const VerificationBanner({
    super.key,
    required this.title,
    required this.body,
    required this.actionLabel,
    required this.onTap,
    this.required = false,
  });

  final String title;
  final String body;
  final String actionLabel;
  final VoidCallback onTap;

  /// When true the account cannot sign in until it is verified.
  final bool required;

  @override
  Widget build(BuildContext context) {
    final tint = required ? AppColors.dangerSoft : AppColors.mintSoft;
    final ink = required ? AppColors.danger : AppColors.forest;
    return SambaCard(
      onTap: onTap,
      accent: required ? AppColors.danger : AppColors.clay,
      padding: const EdgeInsets.fromLTRB(18, 16, 14, 16),
      child: Row(
        children: [
          IconTile(
            icon: required ? Icons.gpp_maybe_rounded : Icons.verified_user_outlined,
            tint: tint,
            color: ink,
            size: 42,
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  title,
                  style: GoogleFonts.manrope(
                    fontWeight: FontWeight.w800,
                    color: AppColors.ink,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  body,
                  style: GoogleFonts.manrope(
                    color: AppColors.muted,
                    fontSize: 12.5,
                    height: 1.35,
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(width: 8),
          FilledButton.tonal(
            onPressed: onTap,
            child: Text(actionLabel),
          ),
        ],
      ),
    );
  }
}

class SectionLabel extends StatelessWidget {
  const SectionLabel(this.text, {super.key, this.light = false});

  final String text;
  final bool light;

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        Container(
          width: 18,
          height: 3,
          decoration: BoxDecoration(
            gradient: AppColors.accentGlow,
            borderRadius: BorderRadius.circular(3),
          ),
        ),
        const SizedBox(width: 8),
        Text(
          text.toUpperCase(),
          style: GoogleFonts.manrope(
            fontSize: 11,
            letterSpacing: 1.5,
            fontWeight: FontWeight.w800,
            color: light ? AppColors.mint : AppColors.muted,
          ),
        ),
      ],
    );
  }
}

class LiveDot extends StatefulWidget {
  const LiveDot({super.key, required this.live, this.color = AppColors.leaf});

  final bool live;
  final Color color;

  @override
  State<LiveDot> createState() => _LiveDotState();
}

class _LiveDotState extends State<LiveDot> with SingleTickerProviderStateMixin {
  late final AnimationController _pulse = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 1600),
  );

  @override
  void initState() {
    super.initState();
    if (widget.live) _pulse.repeat();
  }

  @override
  void didUpdateWidget(covariant LiveDot oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.live && !_pulse.isAnimating) {
      _pulse.repeat();
    } else if (!widget.live && _pulse.isAnimating) {
      _pulse.stop();
    }
  }

  @override
  void dispose() {
    _pulse.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (!widget.live) {
      return Semantics(
        label: 'Offline',
        child: Container(
          width: 9,
          height: 9,
          decoration: BoxDecoration(
            color: AppColors.muted.withValues(alpha: 0.45),
            shape: BoxShape.circle,
          ),
        ),
      );
    }

    return Semantics(
      label: 'Online',
      child: AnimatedBuilder(
      animation: _pulse,
      builder: (context, child) {
        final wave = (math.sin(_pulse.value * math.pi * 2) + 1) / 2;
        return SizedBox(
          width: 18,
          height: 18,
          child: Stack(
            alignment: Alignment.center,
            children: [
              Container(
                width: 9 + (wave * 9),
                height: 9 + (wave * 9),
                decoration: BoxDecoration(
                  color: widget.color.withValues(alpha: 0.28 * (1 - wave)),
                  shape: BoxShape.circle,
                ),
              ),
              Container(
                width: 9,
                height: 9,
                decoration: BoxDecoration(
                  color: widget.color,
                  shape: BoxShape.circle,
                ),
              ),
            ],
          ),
        );
      },
    ),
    );
  }
}

class OfflineBanner extends StatelessWidget {
  const OfflineBanner({
    super.key,
    required this.offline,
    this.pending = 0,
    this.live = false,
  });

  final bool offline;
  final int pending;
  final bool live;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final waiting = pending > 0;
    final connected = !offline && live;
    final text = offline
        ? (waiting ? l10n.offlinePending(pending) : l10n.offlineLocal)
        : live
            ? (waiting ? l10n.liveSyncing(pending) : l10n.liveRefresh)
            : (waiting ? l10n.apiPending(pending) : l10n.apiCached);

    final tone = offline
        ? AppColors.clay
        : live
            ? AppColors.forest
            : AppColors.danger;
    final bg = offline
        ? AppColors.claySoft
        : live
            ? AppColors.mintSoft
            : AppColors.dangerSoft;

    return AnimatedContainer(
      duration: const Duration(milliseconds: 320),
      curve: Curves.easeOut,
      width: double.infinity,
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: tone.withValues(alpha: 0.16)),
      ),
      child: Row(
        children: [
          LiveDot(live: connected),
          const SizedBox(width: 10),
          Icon(
            offline
                ? Icons.cloud_off_rounded
                : live
                    ? Icons.cloud_done_rounded
                    : Icons.cloud_sync_rounded,
            size: 18,
            color: tone,
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              text,
              style: GoogleFonts.manrope(
                fontSize: 13,
                color: AppColors.ink,
                fontWeight: FontWeight.w600,
                height: 1.35,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class IntegrityChip extends StatelessWidget {
  const IntegrityChip({super.key, required this.hash});

  final String hash;

  @override
  Widget build(BuildContext context) {
    if (hash.isEmpty) return const SizedBox.shrink();
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 7),
      decoration: BoxDecoration(
        color: AppColors.infoSoft,
        borderRadius: BorderRadius.circular(999),
        border: Border.all(color: AppColors.info.withValues(alpha: 0.16)),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          const Icon(Icons.shield_rounded, size: 15, color: AppColors.info),
          const SizedBox(width: 6),
          Flexible(
            child: Text(
              '${context.l10n.integrity} $hash',
              overflow: TextOverflow.ellipsis,
              style: GoogleFonts.manrope(
                fontSize: 12,
                color: AppColors.info,
                fontWeight: FontWeight.w700,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class PatientAvatar extends StatelessWidget {
  const PatientAvatar({
    super.key,
    this.size = 52,
    this.ring = true,
    this.photoUrl,
    this.apiBaseUrl,
  });

  final double size;
  final bool ring;
  final String? photoUrl;
  final String? apiBaseUrl;

  String? get _resolvedUrl {
    final raw = (photoUrl ?? '').trim();
    if (raw.isEmpty) return null;
    if (raw.startsWith('http://') || raw.startsWith('https://') || raw.startsWith('data:')) {
      return raw;
    }
    final base = (apiBaseUrl ?? '').replaceAll(RegExp(r'/$'), '');
    if (base.isEmpty) return raw;
    return '$base$raw';
  }

  @override
  Widget build(BuildContext context) {
    final url = _resolvedUrl;
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(size * 0.34),
        border: ring
            ? Border.all(color: AppColors.gold.withValues(alpha: 0.7), width: 2)
            : null,
        boxShadow: AppColors.softShadow,
      ),
      child: ClipRRect(
        borderRadius: BorderRadius.circular(size * 0.32),
        child: url == null
            ? Image.asset(
                AppImages.avatar,
                fit: BoxFit.cover,
                filterQuality: FilterQuality.medium,
              )
            : url.startsWith('data:')
                ? Image.memory(
                    base64Decode(url.split(',').last),
                    fit: BoxFit.cover,
                    filterQuality: FilterQuality.medium,
                    errorBuilder: (context, error, stackTrace) => Image.asset(
                      AppImages.avatar,
                      fit: BoxFit.cover,
                    ),
                  )
                : Image.network(
                    url,
                    fit: BoxFit.cover,
                    filterQuality: FilterQuality.medium,
                    errorBuilder: (context, error, stackTrace) => Image.asset(
                      AppImages.avatar,
                      fit: BoxFit.cover,
                    ),
                  ),
      ),
    );
  }
}

class IconTile extends StatelessWidget {
  const IconTile({
    super.key,
    required this.icon,
    required this.tint,
    required this.color,
    this.size = 44,
    this.semanticLabel,
  });

  final IconData icon;
  final Color tint;
  final Color color;
  final double size;
  final String? semanticLabel;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      label: semanticLabel,
      image: true,
      child: Container(
        width: size,
        height: size,
        decoration: BoxDecoration(
          color: tint,
          borderRadius: BorderRadius.circular(size * 0.34),
        ),
        child: Icon(icon, color: color, size: size * 0.52, semanticLabel: semanticLabel),
      ),
    );
  }
}

/// Colour and icon language shared by records, badges and filters.
abstract final class RecordStyle {
  static IconData icon(RecordKind kind) => switch (kind) {
        RecordKind.visit => Icons.medical_services_rounded,
        RecordKind.prescription => Icons.medication_rounded,
        RecordKind.lab => Icons.biotech_rounded,
        RecordKind.radiology => Icons.radar_rounded,
        RecordKind.vaccine => Icons.vaccines_rounded,
      };

  static Color color(RecordKind kind) => switch (kind) {
        RecordKind.visit => AppColors.forest,
        RecordKind.prescription => AppColors.info,
        RecordKind.lab => AppColors.clay,
        RecordKind.radiology => AppColors.ward,
        RecordKind.vaccine => AppColors.leaf,
      };

  static Color tint(RecordKind kind) => switch (kind) {
        RecordKind.visit => AppColors.mintSoft,
        RecordKind.prescription => AppColors.infoSoft,
        RecordKind.lab => AppColors.claySoft,
        RecordKind.radiology => const Color(0xFFECEFF1),
        RecordKind.vaccine => AppColors.mintSoft,
      };

  static String label(RecordKind kind, [BuildContext? context]) {
    if (context != null) {
      final l10n = context.l10n;
      return switch (kind) {
        RecordKind.visit => l10n.recordKindVisit,
        RecordKind.prescription => l10n.recordKindMedication,
        RecordKind.lab => l10n.recordKindLab,
        RecordKind.radiology => l10n.recordKindRadiology,
        RecordKind.vaccine => l10n.recordKindVaccine,
      };
    }
    return switch (kind) {
      RecordKind.visit => 'Visit',
      RecordKind.prescription => 'Medication',
      RecordKind.lab => 'Lab',
      RecordKind.radiology => 'Radiology',
      RecordKind.vaccine => 'Vaccine',
    };
  }
}

class KindBadge extends StatelessWidget {
  const KindBadge({super.key, required this.kind});

  final RecordKind kind;

  @override
  Widget build(BuildContext context) {
    final color = RecordStyle.color(kind);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
      decoration: BoxDecoration(
        color: RecordStyle.tint(kind),
        borderRadius: BorderRadius.circular(999),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(RecordStyle.icon(kind), size: 14, color: color),
          const SizedBox(width: 5),
          Text(
            RecordStyle.label(kind, context),
            style: GoogleFonts.manrope(
              fontSize: 12,
              fontWeight: FontWeight.w800,
              color: color,
            ),
          ),
        ],
      ),
    );
  }
}

class SambaQuote extends StatelessWidget {
  const SambaQuote({super.key, this.light = true});

  final bool light;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Container(
          width: 36,
          height: 2,
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(2),
            color: light
                ? Colors.white.withValues(alpha: 0.2)
                : AppColors.line,
          ),
        ),
        const SizedBox(height: 10),
        Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(
              Icons.health_and_safety_rounded,
              size: 14,
              color: light ? AppColors.gold : AppColors.clay,
            ),
            const SizedBox(width: 7),
            Flexible(
              child: Text(
                context.l10n.brandQuote,
                style: GoogleFonts.fraunces(
                  fontSize: 14.5,
                  color: light
                      ? Colors.white.withValues(alpha: 0.75)
                      : AppColors.forest,
                  height: 1.3,
                ),
              ),
            ),
          ],
        ),
      ],
    );
  }
}

class ScreenTitle extends StatelessWidget {
  const ScreenTitle({super.key, required this.title, this.subtitle});

  final String title;
  final String? subtitle;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          title,
          style: GoogleFonts.fraunces(
            fontSize: 30,
            height: 1.1,
            fontWeight: FontWeight.w600,
            color: AppColors.ink,
            letterSpacing: -0.6,
          ),
        ),
        if (subtitle != null) ...[
          const SizedBox(height: 8),
          Text(
            subtitle!,
            style: GoogleFonts.manrope(
              color: AppColors.muted,
              height: 1.5,
              fontSize: 15,
            ),
          ),
        ],
      ],
    );
  }
}

class ScreenHeader extends StatelessWidget {
  const ScreenHeader({
    super.key,
    required this.title,
    this.subtitle,
    this.onBack,
    this.trailing,
  });

  final String title;
  final String? subtitle;
  final VoidCallback? onBack;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) {
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (onBack != null) ...[
          Pressable(
            onTap: onBack,
            child: Semantics(
              button: true,
              label: MaterialLocalizations.of(context).backButtonTooltip,
              child: Container(
                width: 44,
                height: 44,
                decoration: BoxDecoration(
                  color: AppColors.cream,
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(color: AppColors.line),
                  boxShadow: AppColors.softShadow,
                ),
                child: const Icon(Icons.arrow_back_rounded, size: 20),
              ),
            ),
          ),
          const SizedBox(width: 12),
        ],
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                title,
                style: GoogleFonts.fraunces(
                  fontSize: 24,
                  fontWeight: FontWeight.w600,
                  color: AppColors.ink,
                  letterSpacing: -0.4,
                ),
              ),
              if (subtitle != null) ...[
                const SizedBox(height: 4),
                Text(
                  subtitle!,
                  style: GoogleFonts.manrope(
                    color: AppColors.muted,
                    fontWeight: FontWeight.w600,
                    fontSize: 13.5,
                    height: 1.4,
                  ),
                ),
              ],
            ],
          ),
        ),
        if (trailing != null) ...[
          const SizedBox(width: 8),
          trailing!,
        ],
      ],
    );
  }
}

class ErrorBanner extends StatelessWidget {
  const ErrorBanner({super.key, required this.message, this.hint});

  final String message;
  final String? hint;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.fromLTRB(14, 12, 14, 12),
      decoration: BoxDecoration(
        color: AppColors.dangerSoft,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: AppColors.danger.withValues(alpha: 0.25)),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Icon(Icons.error_outline_rounded, color: AppColors.danger, size: 20),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  message,
                  style: GoogleFonts.manrope(
                    color: AppColors.danger,
                    fontWeight: FontWeight.w800,
                    height: 1.35,
                  ),
                ),
                if (hint != null) ...[
                  const SizedBox(height: 4),
                  Text(
                    hint!,
                    style: GoogleFonts.manrope(
                      color: AppColors.ink.withValues(alpha: 0.7),
                      fontWeight: FontWeight.w600,
                      fontSize: 12.5,
                      height: 1.35,
                    ),
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}
