This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

## 카카오톡 공유

카카오디벨로퍼스 앱의 JavaScript SDK 도메인에 프론트 주소를, 웹 도메인에 초대 링크 주소를 등록한다.
빌드 전에 공개 JavaScript 키를 NEXT_PUBLIC_KAKAO_JS_KEY에 설정한다. 어드민 키와 REST API 키는 사용하지 않는다.
키가 없어도 문구 복사와 지원 기기의 기본 공유는 사용할 수 있다.

모임장이 확정을 완료하면 공유할 내용을 한 번 보여준다. 받는 사람은 사용자가 직접 고른다.
응답 수집 중에는 등록한 참여자 중 미응답자가 있을 때만 알림 문구를 제공한다.
[공유 문서](https://developers.kakao.com/docs/ko/kakaotalk-share/js-link)와
[SDK 버전 및 무결성 값](https://developers.kakao.com/docs/ko/javascript/download)을 함께 확인한다.
