<script setup lang="ts">
withDefaults(defineProps<{ size?: number }>(), { size: 24 })

let sequence = 0
const uid = `brand-${++sequence}`
const flow = `${uid}-flow`
const glow = `${uid}-glow`
const shadow = `${uid}-shadow`

const glyphPath = `M24.78 28.20Q23.25 24.63 21.59 23.09Q19.93 21.56 21.59 21.31Q23.25 21.05 25.29 21.44Q27.33 21.82 27.20 23.09Q27.08 24.37 27.84 27.18Q30.91 26.41 32.57 25.65Q34.23 24.88 35.63 25.01Q37.03 25.14 37.80 25.78Q38.57 26.41 35.50 27.31Q32.44 28.20 28.61 29.48Q29.63 32.29 30.91 34.59Q40.86 31.01 43.16 29.73Q45.46 28.46 47.89 29.61Q50.31 30.76 46.74 31.78Q43.16 32.80 31.93 36.88Q32.95 39.44 36.01 44.03Q39.08 41.22 40.86 39.31Q42.65 37.39 42.78 35.86Q42.91 34.33 44.44 35.61Q45.97 36.88 46.99 38.16Q48.01 39.44 46.35 39.82Q44.69 40.20 37.54 46.08Q41.37 51.18 46.48 53.61Q51.59 56.03 52.35 54.12Q53.12 52.20 53.89 48.37Q54.65 44.54 55.29 50.42Q55.93 56.29 56.70 58.20Q57.46 60.12 54.27 59.99Q51.08 59.86 45.59 57.06Q40.10 54.25 34.99 48.12Q29.63 51.44 23.88 53.35Q18.14 55.27 13.80 55.01Q9.46 54.76 14.31 53.61Q19.16 52.46 24.14 50.54Q29.12 48.63 33.20 45.57Q31.16 42.50 29.12 38.16Q17.88 42.50 14.95 43.78Q12.01 45.05 8.82 43.91Q5.63 42.76 8.56 42.12Q11.50 41.48 16.22 40.20Q20.95 38.93 27.84 35.86Q26.56 32.80 25.54 30.50Q19.67 32.29 17.50 33.18Q15.33 34.07 12.78 32.93Q10.22 31.78 13.80 31.39Q17.37 31.01 24.78 28.20ZM18.14 12.63Q15.07 17.99 10.99 20.80Q6.90 23.61 9.33 20.67Q11.76 17.73 13.80 14.16Q15.84 10.58 14.95 8.41Q14.05 6.24 16.10 6.50Q18.14 6.75 19.93 7.65Q21.71 8.54 20.69 9.18Q19.67 9.82 18.90 11.35Q21.97 11.09 25.80 10.07Q29.63 9.05 30.14 10.71Q30.65 12.37 25.29 13.01Q19.93 13.65 18.14 12.63ZM37.29 10.33Q34.23 14.41 31.03 16.58Q27.84 18.75 29.63 16.58Q31.42 14.41 33.71 10.71Q36.01 7.01 35.12 5.35Q34.23 3.69 36.40 4.07Q38.57 4.45 39.84 5.22Q41.12 5.99 40.10 6.75Q39.08 7.52 38.06 8.80Q41.37 8.80 45.21 7.77Q49.04 6.75 50.69 8.03Q52.35 9.31 45.59 10.46Q38.82 11.60 37.29 10.33ZM38.57 13.65Q40.35 13.65 42.40 14.16Q44.44 14.67 43.93 16.46Q43.42 18.24 41.89 17.61Q40.35 16.97 38.57 15.43Q36.78 13.65 38.57 13.65ZM33.46 19.78Q35.76 19.52 37.54 19.90Q39.33 20.29 39.08 22.07Q38.82 23.86 36.52 22.84Q34.23 21.82 32.82 20.80Q31.42 19.78 33.46 19.78ZM18.90 16.97Q17.88 15.43 20.05 15.69Q22.22 15.95 23.25 16.71Q24.27 17.48 23.76 19.01Q23.25 20.54 21.71 19.52Q20.18 18.50 18.90 16.97Z`
</script>

<template>
  <svg
    :width="size"
    :height="size"
    viewBox="0 0 64 64"
    fill="none"
    aria-hidden="true"
  >
    <defs>
      <linearGradient :id="flow" x1="8" y1="5" x2="57" y2="59" gradientUnits="userSpaceOnUse">
        <stop offset="0" stop-color="#d79d3f" />
        <stop offset="0.24" stop-color="#e2646d" />
        <stop offset="0.48" stop-color="#9a67d6" />
        <stop offset="0.72" stop-color="#32b9d6" />
        <stop offset="1" stop-color="#76cf91" />
      </linearGradient>
      <filter :id="glow" x="-30%" y="-30%" width="160%" height="160%">
        <feGaussianBlur stdDeviation="1.2" result="blur" />
        <feMerge>
          <feMergeNode in="blur" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>
      <filter :id="shadow" x="-20%" y="-20%" width="140%" height="140%">
        <feDropShadow dx="0" dy="0.6" stdDeviation="0.7" flood-color="#000" flood-opacity="0.16" />
      </filter>
    </defs>

    <path :d="glyphPath" fill="#737983" fill-opacity="0.16" />

    <path
      :d="glyphPath"
      :stroke="`url(#${flow})`"
      stroke-opacity="0.42"
      stroke-width="1.9"
      stroke-linejoin="round"
      :filter="`url(#${shadow})`"
    />

    <path
      :d="glyphPath"
      :stroke="`url(#${flow})`"
      stroke-width="2.25"
      stroke-linejoin="round"
      pathLength="100"
      stroke-dasharray="20 80"
      :filter="`url(#${glow})`"
    >
      <animate
        attributeName="stroke-dashoffset"
        values="100;0"
        dur="4.8s"
        calcMode="spline"
        keyTimes="0;1"
        keySplines="0.42 0 0.2 1"
        repeatCount="indefinite"
      />
    </path>
  </svg>
</template>
