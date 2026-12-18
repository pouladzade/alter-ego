import { useId, type JSX } from 'react';

/**
 * Inline brand assets (design/cortex/wordmark.svg and mark.svg). They are inline
 * instead of `<img>` sources so `currentColor` follows the token theme in light,
 * dark and high contrast modes.
 */

interface BrandProps {
  className?: string;
}

export function Wordmark({ className }: BrandProps): JSX.Element {
  // The mark can be on the page twice (rail and narrow bar); each needs its own title id.
  const titleId = useId();
  return (
    <svg
      className={className}
      viewBox="0 0 4694 970"
      role="img"
      aria-labelledby={titleId}
      focusable="false"
    >
      <title id={titleId}>alter—ego</title>
      <g fill="currentColor" transform="translate(-3 735) scale(1 -1)">
        <path
          transform="translate(0 0)"
          d="M224 -14Q171 -14 129.0 4.5Q87 23 62.5 58.5Q38 94 38 145Q38 196 62.5 230.5Q87 265 130.5 282.5Q174 300 230 300H366V328Q366 363 344.0 385.5Q322 408 274 408Q227 408 204.0 386.5Q181 365 174 331L58 370Q70 408 96.5 439.5Q123 471 167.5 490.5Q212 510 276 510Q374 510 431.0 461.0Q488 412 488 319V134Q488 104 516 104H556V0H472Q435 0 411.0 18.0Q387 36 387 66V67H368Q364 55 350.0 35.5Q336 16 306.0 1.0Q276 -14 224 -14ZM246 88Q299 88 332.5 117.5Q366 147 366 196V206H239Q204 206 184.0 191.0Q164 176 164 149Q164 122 185.0 105.0Q206 88 246 88Z"
        />
        <path transform="translate(543 0)" d="M70 0V700H196V0Z" />
        <path
          transform="translate(774 0)"
          d="M260 0Q211 0 180.5 30.5Q150 61 150 112V392H26V496H150V650H276V496H412V392H276V134Q276 104 304 104H400V0Z"
        />
        <path
          transform="translate(1195 0)"
          d="M296 -14Q222 -14 165.5 17.5Q109 49 77.5 106.5Q46 164 46 242V254Q46 332 77.0 389.5Q108 447 164.0 478.5Q220 510 294 510Q367 510 421.0 477.5Q475 445 505.0 387.5Q535 330 535 254V211H174Q176 160 212.0 128.0Q248 96 300 96Q353 96 378.0 119.0Q403 142 416 170L519 116Q505 90 478.5 59.5Q452 29 408.0 7.5Q364 -14 296 -14ZM175 305H407Q403 348 372.5 374.0Q342 400 293 400Q242 400 212.0 374.0Q182 348 175 305Z"
        />
        <path
          transform="translate(1737 0)"
          d="M70 0V496H194V440H212Q223 470 248.5 484.0Q274 498 308 498H368V386H306Q258 386 227.0 360.5Q196 335 196 282V0Z"
        />
        <path transform="translate(2098 0)" d="M68 198V312H820V198Z" />
        <path
          transform="translate(2951 0)"
          d="M296 -14Q222 -14 165.5 17.5Q109 49 77.5 106.5Q46 164 46 242V254Q46 332 77.0 389.5Q108 447 164.0 478.5Q220 510 294 510Q367 510 421.0 477.5Q475 445 505.0 387.5Q535 330 535 254V211H174Q176 160 212.0 128.0Q248 96 300 96Q353 96 378.0 119.0Q403 142 416 170L519 116Q505 90 478.5 59.5Q452 29 408.0 7.5Q364 -14 296 -14ZM175 305H407Q403 348 372.5 374.0Q342 400 293 400Q242 400 212.0 374.0Q182 348 175 305Z"
        />
        <path
          transform="translate(3493 0)"
          d="M46 246V262Q46 340 77.0 395.5Q108 451 159.5 480.5Q211 510 272 510Q340 510 375.0 486.0Q410 462 426 436H444V496H568V-88Q568 -139 538.0 -169.5Q508 -200 458 -200H126V-90H414Q442 -90 442 -60V69H424Q414 53 396.0 36.5Q378 20 348.0 9.0Q318 -2 272 -2Q211 -2 159.5 27.5Q108 57 77.0 112.5Q46 168 46 246ZM308 108Q366 108 405.0 145.0Q444 182 444 249V259Q444 327 405.5 363.5Q367 400 308 400Q250 400 211.0 363.5Q172 327 172 259V249Q172 182 211.0 145.0Q250 108 308 108Z"
        />
        <path
          transform="translate(4096 0)"
          d="M306 -14Q232 -14 173.0 16.0Q114 46 80.0 103.0Q46 160 46 240V256Q46 336 80.0 393.0Q114 450 173.0 480.0Q232 510 306 510Q380 510 439.0 480.0Q498 450 532.0 393.0Q566 336 566 256V240Q566 160 532.0 103.0Q498 46 439.0 16.0Q380 -14 306 -14ZM306 98Q364 98 402.0 135.5Q440 173 440 243V253Q440 323 402.5 360.5Q365 398 306 398Q248 398 210.0 360.5Q172 323 172 253V243Q172 173 210.0 135.5Q248 98 306 98Z"
        />
      </g>
    </svg>
  );
}

export function CortexMark({ className }: BrandProps): JSX.Element {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      role="img"
      aria-labelledby="cortex-mark-title"
      focusable="false"
    >
      <title id="cortex-mark-title">Alter Ego Cortex mark</title>
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="1.75" />
      <path
        d="M8 7 16 10 10 17Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <g fill="currentColor">
        <circle cx="8" cy="7" r="1.5" />
        <circle cx="16" cy="10" r="1.5" />
        <circle cx="10" cy="17" r="1.5" />
      </g>
    </svg>
  );
}
