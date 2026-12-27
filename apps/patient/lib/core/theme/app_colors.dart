import 'package:flutter/material.dart';

/// Clinical hospital palette: trust blue, clean white, calm teal accents.
abstract final class AppColors {
  static const Color forest = Color(0xFF1565C0);
  static const Color forestDeep = Color(0xFF0D47A1);
  static const Color forestLight = Color(0xFF42A5F5);
  static const Color leaf = Color(0xFF00897B);
  static const Color mint = Color(0xFFE0F7FA);
  static const Color mintSoft = Color(0xFFF0FAFB);
  static const Color sand = Color(0xFFF4F8FB);
  static const Color clay = Color(0xFF00838F);
  static const Color claySoft = Color(0xFFE0F7FA);
  /// Light accent for dark surfaces (hero panels, night cards).
  static const Color gold = Color(0xFF81D4FA);
  /// Dark accent for light surfaces (care hubs, menu rows).
  static const Color goldDeep = Color(0xFF0D47A1);
  static const Color goldSoft = Color(0xFFE3F2FD);
  static const Color ink = Color(0xFF1A2B3C);
  static const Color muted = Color(0xFF6B7C8F);
  static const Color cream = Color(0xFFFFFFFF);
  static const Color line = Color(0xFFD8E4ED);
  static const Color danger = Color(0xFFC62828);
  static const Color dangerSoft = Color(0xFFFFEBEE);
  static const Color info = Color(0xFF1565C0);
  static const Color infoSoft = Color(0xFFE3F2FD);
  static const Color ward = Color(0xFF78909C);

  // --- Dark theme palette ---
  static const Color darkSurface = Color(0xFF121820);
  static const Color darkCard = Color(0xFF1A2430);
  static const Color darkScaffold = Color(0xFF0E141C);
  static const Color darkInk = Color(0xFFE4EAF0);
  static const Color darkMuted = Color(0xFF8899AA);
  static const Color darkLine = Color(0xFF2A3848);
  static const Color darkMint = Color(0xFF1A3038);
  static const Color darkMintSoft = Color(0xFF152830);
  static const Color darkInfoSoft = Color(0xFF142640);

  static const LinearGradient heroGradient = LinearGradient(
    begin: Alignment.topLeft,
    end: Alignment.bottomRight,
    colors: [Color(0xFF42A5F5), Color(0xFF1565C0), Color(0xFF0A3D7A)],
    stops: [0.0, 0.5, 1.0],
  );

  static const LinearGradient canvasGradient = LinearGradient(
    begin: Alignment.topCenter,
    end: Alignment.bottomCenter,
    colors: [Color(0xFFF8FBFE), sand],
  );

  static const LinearGradient accentGlow = LinearGradient(
    begin: Alignment.topLeft,
    end: Alignment.bottomRight,
    colors: [forestLight, clay],
  );

  static const LinearGradient goldGlow = accentGlow;

  static List<BoxShadow> get softShadow => [
        BoxShadow(
          color: forest.withValues(alpha: 0.08),
          blurRadius: 24,
          offset: const Offset(0, 10),
        ),
      ];

  static List<BoxShadow> get forestShadow => [
        BoxShadow(
          color: forest.withValues(alpha: 0.22),
          blurRadius: 28,
          offset: const Offset(0, 12),
        ),
      ];
}
