/** 登入者名字旁的藍色勾勾。訪客可以取一樣的名字，但沒有它 */
export default function VerifiedBadge({ size = 13 }) {
  return (
    <svg role="img" aria-label="已登入" data-testid="verified" width={size} height={size} viewBox="0 0 16 16" style={badge}>
      <title>已登入</title>
      <circle cx="8" cy="8" r="8" fill="#4da3ff" />
      <path d="M4 8.3l2.7 2.7L12 5.6" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const badge = { display: 'inline-block', flexShrink: 0, verticalAlign: 'middle' };
