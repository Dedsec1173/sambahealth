import 'package:flutter/material.dart';

class ShimmerBlock extends StatefulWidget {
  const ShimmerBlock({
    super.key,
    this.width,
    this.height = 16,
    this.borderRadius = 8,
  });

  final double? width;
  final double height;
  final double borderRadius;

  @override
  State<ShimmerBlock> createState() => _ShimmerBlockState();
}

class _ShimmerBlockState extends State<ShimmerBlock>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller;

  @override
  void initState() {
    super.initState();
    _controller = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 1400),
    )..repeat();
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final brightness = Theme.of(context).brightness;
    final baseColor = brightness == Brightness.dark
        ? const Color(0xFF2A3444)
        : const Color(0xFFE8EDF2);
    final highlightColor = brightness == Brightness.dark
        ? const Color(0xFF3A4858)
        : const Color(0xFFF4F7FA);

    return AnimatedBuilder(
      animation: _controller,
      builder: (context, child) {
        return Container(
          width: widget.width,
          height: widget.height,
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(widget.borderRadius),
            gradient: LinearGradient(
              begin: Alignment(-1.0 + 2.0 * _controller.value, 0),
              end: Alignment(-1.0 + 2.0 * _controller.value + 1.0, 0),
              colors: [baseColor, highlightColor, baseColor],
            ),
          ),
        );
      },
    );
  }
}

class ShimmerCard extends StatelessWidget {
  const ShimmerCard({super.key, this.height = 120});

  final double height;

  @override
  Widget build(BuildContext context) {
    final brightness = Theme.of(context).brightness;
    final cardColor = brightness == Brightness.dark
        ? const Color(0xFF1A2430)
        : Colors.white;

    return Container(
      height: height,
      decoration: BoxDecoration(
        color: cardColor,
        borderRadius: BorderRadius.circular(22),
        border: Border.all(
          color: brightness == Brightness.dark
              ? const Color(0xFF2A3848)
              : const Color(0xFFD8E4ED),
          width: 0.8,
        ),
      ),
      padding: const EdgeInsets.all(18),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          const ShimmerBlock(width: 140, height: 14),
          const SizedBox(height: 10),
          const ShimmerBlock(height: 12),
          const Spacer(),
          Row(
            children: [
              const ShimmerBlock(width: 60, height: 12),
              const SizedBox(width: 12),
              const ShimmerBlock(width: 80, height: 12),
            ],
          ),
        ],
      ),
    );
  }
}

class WalletLoadingSkeleton extends StatelessWidget {
  const WalletLoadingSkeleton({super.key});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 10, 20, 110),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const ShimmerBlock(width: 200, height: 28, borderRadius: 12),
          const SizedBox(height: 6),
          const ShimmerBlock(width: 120, height: 14),
          const SizedBox(height: 20),
          const ShimmerCard(height: 140),
          const SizedBox(height: 14),
          const ShimmerCard(height: 100),
          const SizedBox(height: 14),
          Row(
            children: [
              Expanded(child: const ShimmerCard(height: 80)),
              const SizedBox(width: 10),
              Expanded(child: const ShimmerCard(height: 80)),
              const SizedBox(width: 10),
              Expanded(child: const ShimmerCard(height: 80)),
            ],
          ),
          const SizedBox(height: 14),
          const ShimmerCard(height: 120),
        ],
      ),
    );
  }
}
