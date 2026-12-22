// 이모티콘 목록. 화면(feature.js)과 서버(server.js)가 함께 쓴다. id는 저장된 대화에 남으므로 바꾸지 않는다.
export const STICKERS = {
  '친구들': [
    { id: 'st_bear_hi', emoji: '🧸', text: '반가워~', bg: '#FEF3C7', color: '#A65300' },
    { id: 'st_cat_love', emoji: '😻', text: '하트 뿅뿅', bg: '#FCE7F3', color: '#B81D62' },
    { id: 'st_dog_ok', emoji: '🐶', text: '콜! 좋아요', bg: '#DCFCE7', color: '#137A38' },
    { id: 'st_rabbit_lol', emoji: '🐰', text: 'ㅋㅋㅋㅋㅋ', bg: '#E0E7FF', color: '#4F46E5' },
    { id: 'st_duck_cry', emoji: '🐥', text: '감동이야ㅠ', bg: '#DBEAFE', color: '#1D55CF' },
    { id: 'st_panda_sleep', emoji: '🐼', text: '잘자요 zZ', bg: '#F3F4F6', color: '#4B5563' },
    { id: 'st_fox_cheer', emoji: '🦊', text: '할 수 있어!', bg: '#FFEDD5', color: '#B84309' },
    { id: 'st_tiger_wow', emoji: '🐯', text: '최고다!!', bg: '#FEF9C3', color: '#8F6000' },
  ],
  '리액션': [
    { id: 'st_thumbs', emoji: '👍', text: '엄지척!', bg: '#FEF08A', color: '#854D0E' },
    { id: 'st_clap', emoji: '👏', text: '박수갈채', bg: '#E0F2FE', color: '#0369A1' },
    { id: 'st_party', emoji: '🎉', text: '파티타임!', bg: '#F3E8FF', color: '#7E22CE' },
    { id: 'st_coffee', emoji: '☕', text: '여유로움', bg: '#FFEDD5', color: '#9A3412' },
    { id: 'st_fire', emoji: '🔥', text: '열정가득', bg: '#FEE2E2', color: '#B91C1C' },
    { id: 'st_heart', emoji: '💝', text: '진심이야', bg: '#FFE4E6', color: '#BE123C' },
    { id: 'st_question', emoji: '🤔', text: '음... 글쎄?', bg: '#F1F5F9', color: '#334155' },
    { id: 'st_fighting', emoji: '🚀', text: '출발~!', bg: '#ECFCCB', color: '#3F6212' },
  ],
};
export const EMOJI = [
  '😀', '😂', '🥰', '😎', '🥳', '😭', '😱', '🤔', '👍', '👏', '🙌', '🙏', '❤️', '💛', '🔥', '✨',
  '🎉', '⭐', '🍕', '🍗', '🍰', '🎮', '🎵', '💡', '📌', '✅', '💯', '💤', '🐶', '🐱', '🐰', '🐻',
];
export const COLORS = ['#FFA93F', '#FF7B6B', '#F27BC0', '#B48CF2', '#6FA8FF', '#4FD1B5'];
export const MAX_TEXT = 300;
export const ALL = '채팅/전체';
export const ROOM = '채팅/방/';
