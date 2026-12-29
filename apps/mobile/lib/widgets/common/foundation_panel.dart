import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter_app/config/theme.dart';

class FoundationPanel extends StatelessWidget {
  final Widget child;
  final EdgeInsetsGeometry padding;

  const FoundationPanel({
    super.key,
    required this.child,
    this.padding = const EdgeInsets.all(22),
  });

  @override
  Widget build(BuildContext context) {
    final color = Theme.of(context).brightness == Brightness.dark
        ? AppTheme.darkFeatureColor
        : AppTheme.featureColor;
    return ClipRRect(
      borderRadius: BorderRadius.circular(28),
      child: ColoredBox(
        color: color,
        child: Stack(
          children: [
            Positioned(
              right: -56,
              top: -50,
              child: IgnorePointer(
                child: SizedBox.square(
                  dimension: 184,
                  child: Stack(
                    alignment: Alignment.center,
                    children: [
                      for (final size in [184.0, 142.0, 100.0])
                        Transform.rotate(
                          angle: 0.55,
                          child: Container(
                            width: size,
                            height: size,
                            decoration: BoxDecoration(
                              borderRadius: BorderRadius.circular(54),
                              border: Border.all(
                                color: AppTheme.highlightColor.withValues(
                                  alpha: 0.22,
                                ),
                              ),
                            ),
                          ),
                        ),
                    ],
                  ),
                ),
              ),
            ),
            Padding(padding: padding, child: child),
          ],
        ),
      ),
    );
  }
}

class FoundationMark extends StatelessWidget {
  const FoundationMark({super.key});

  @override
  Widget build(BuildContext context) {
    return Container(
      width: 48,
      height: 48,
      decoration: BoxDecoration(
        color: AppTheme.highlightColor,
        borderRadius: BorderRadius.circular(15),
      ),
      child: const Icon(
        Icons.layers_outlined,
        color: AppTheme.onHighlightColor,
      ),
    );
  }
}

class FoundationArtwork extends StatelessWidget {
  const FoundationArtwork({super.key});

  @override
  Widget build(BuildContext context) {
    const layers = [
      (Color(0xFF253F31), Color(0xFF507953)),
      (Color(0xFF355641), Color(0xFF7AA66B)),
      (Color(0xFF567354), AppTheme.highlightColor),
    ];

    return ExcludeSemantics(
      child: SizedBox(
        width: 180,
        height: 146,
        child: Stack(
          alignment: Alignment.topCenter,
          children: [
            for (final (index, (fill, stroke)) in layers.indexed)
              Positioned(
                top: 20.0 * (layers.length - 1 - index),
                child: Transform.scale(
                  scaleY: 0.62,
                  child: Transform.rotate(
                    angle: math.pi / 4,
                    child: Container(
                      width: 106,
                      height: 106,
                      decoration: BoxDecoration(
                        color: fill,
                        border: Border.all(color: stroke),
                        borderRadius: BorderRadius.circular(23),
                      ),
                    ),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}
