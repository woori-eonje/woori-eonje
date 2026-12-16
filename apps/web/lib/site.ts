export const site = {
  url: "https://woori-eonje.app",
  name: "우리 언제?",
  title: "우리 언제? | 모임 일정 조율과 약속 시간 투표",
  description: "친구 모임부터 팀 회의까지, 초대 링크로 가능한 시간을 모아 보세요. 참여자는 가입 없이 투표하고 모임장은 가장 잘 맞는 시간을 확인할 수 있어요.",
};

export const siteOpenGraph = {
  type: "website",
  locale: "ko_KR",
  siteName: site.name,
  title: site.title,
  description: site.description,
} as const;
